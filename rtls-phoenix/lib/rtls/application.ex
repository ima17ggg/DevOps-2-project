defmodule Rtls.Application do
  @moduledoc false
  use Application

  @impl true
  def start(_type, _args) do
    postgres_opts =
      Application.get_env(:rtls, :postgres_opts, [])
      |> Keyword.put(:name, Rtls.DB)

    children = [
      {Postgrex, postgres_opts},
      {Phoenix.PubSub, name: Rtls.PubSub},
      RtlsWeb.Presence,
      Rtls.LocationBuffer,
      RtlsWeb.Endpoint
    ]

    opts = [strategy: :one_for_one, name: Rtls.Supervisor]
    Supervisor.start_link(children, opts)
  end
end
