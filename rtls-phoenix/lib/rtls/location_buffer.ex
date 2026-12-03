defmodule Rtls.LocationBuffer do
  @moduledoc """
  GenServer que mantiene la última posición de cada empleado en memoria (acceso O(1))
  y sincroniza en lote con PostgreSQL cada 10 segundos para optimizar escrituras.
  """
  use GenServer
  require Logger

  @flush_interval_ms 10_000
  @offline_timeout_ms 15_000

  def start_link(_opts) do
    GenServer.start_link(__MODULE__, %{}, name: __MODULE__)
  end

  def record(payload) do
    GenServer.cast(__MODULE__, {:record, payload})
  end

  def mark_offline(emp_id) do
    GenServer.call(__MODULE__, {:mark_offline, emp_id})
  end

  def get_all do
    GenServer.call(__MODULE__, :get_all)
  end

  @impl true
  def init(_opts) do
    schedule_flush()
    {:ok, %{latest: %{}, dirty: MapSet.new()}}
  end

  @impl true
  def handle_cast({:record, %{employee_id: emp_id} = payload}, state) do
    emp_key = to_string(emp_id)
    now_ms = System.system_time(:millisecond)

    enriched =
      payload
      |> Map.put(:online, true)
      |> Map.put(:last_seen_ms, now_ms)

    new_latest = Map.put(state.latest, emp_key, enriched)
    new_dirty = MapSet.put(state.dirty, emp_key)
    {:noreply, %{state | latest: new_latest, dirty: new_dirty}}
  end

  @impl true
  def handle_call({:mark_offline, emp_id}, _from, state) do
    emp_key = to_string(emp_id)

    case Map.get(state.latest, emp_key) do
      nil ->
        {:reply, nil, state}

      existing ->
        updated = Map.put(existing, :online, false)
        new_latest = Map.put(state.latest, emp_key, updated)
        {:reply, updated, %{state | latest: new_latest}}
    end
  end

  @impl true
  def handle_call(:get_all, _from, state) do
    now_ms = System.system_time(:millisecond)

    items =
      state.latest
      |> Map.values()
      |> Enum.map(fn item ->
        last_seen = Map.get(item, :last_seen_ms, 0)
        is_online = Map.get(item, :online, false) and (now_ms - last_seen) <= @offline_timeout_ms
        Map.put(item, :online, is_online)
      end)

    {:reply, items, state}
  end

  @impl true
  def handle_info(:flush, state) do
    if MapSet.size(state.dirty) > 0 do
      rows =
        state.dirty
        |> Enum.map(fn emp_key -> Map.get(state.latest, emp_key) end)
        |> Enum.reject(&is_nil/1)
        |> Enum.map(fn item ->
          %{
            id_externo: to_string(item.employee_id),
            name: Map.get(item, :name, "Empleado") || "Empleado",
            role: Map.get(item, :role, "Empleado") || "Empleado",
            lat: item.lat,
            lng: item.lng,
            inside_geofence: Map.get(item, :inside_geofence, true),
            updated_at: Map.get(item, :updated_at)
          }
        end)

      if rows != [] do
        Task.start(fn -> flush_to_postgres(rows) end)
      end
    end

    schedule_flush()
    {:noreply, %{state | dirty: MapSet.new()}}
  end

  defp schedule_flush do
    Process.send_after(self(), :flush, @flush_interval_ms)
  end

  defp flush_to_postgres(rows) do
    unique_rows = Enum.uniq_by(rows, & &1.id_externo)

    {placeholders, params} =
      unique_rows
      |> Enum.with_index()
      |> Enum.map_reduce([], fn {row, idx}, acc ->
        base = idx * 7
        tuple_sql =
          "($#{base + 1}, $#{base + 2}, $#{base + 3}, $#{base + 4}, $#{base + 5}, $#{base + 6}, $#{base + 7})"

        row_params = [
          row.id_externo,
          row.name,
          row.role,
          row.lat * 1.0,
          row.lng * 1.0,
          row.inside_geofence == true,
          parse_datetime(row.updated_at)
        ]

        {tuple_sql, acc ++ row_params}
      end)

    sql = """
    INSERT INTO public.locations (id_externo, name, role, lat, lng, inside_geofence, updated_at)
    VALUES #{Enum.join(placeholders, ", ")}
    ON CONFLICT (id_externo) DO UPDATE SET
      name = EXCLUDED.name,
      role = EXCLUDED.role,
      lat = EXCLUDED.lat,
      lng = EXCLUDED.lng,
      inside_geofence = EXCLUDED.inside_geofence,
      updated_at = EXCLUDED.updated_at
    """

    case Postgrex.query(Rtls.DB, sql, params) do
      {:ok, _res} ->
        Logger.debug("[RTLS Buffer] #{length(unique_rows)} ubicaciones sincronizadas en PostgreSQL")

      {:error, reason} ->
        Logger.error("[RTLS Buffer] Error al sincronizar con PostgreSQL: #{inspect(reason)}")
    end
  end

  defp parse_datetime(%DateTime{} = dt), do: dt

  defp parse_datetime(iso) when is_binary(iso) do
    case DateTime.from_iso8601(iso) do
      {:ok, dt, _offset} -> dt
      _ -> DateTime.utc_now()
    end
  end

  defp parse_datetime(_), do: DateTime.utc_now()
end
