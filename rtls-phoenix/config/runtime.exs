import Config

port = String.to_integer(System.get_env("PORT") || "4000")

secret_key_base =
  System.get_env("SECRET_KEY_BASE") ||
    "rtls_phoenix_super_secret_key_base_for_signing_tokens_at_least_64_bytes_long_2026"

postgres_opts =
  case System.get_env("DATABASE_URL") do
    url when is_binary(url) and url != "" ->
      uri = URI.parse(url)
      [username, password] =
        case uri.userinfo do
          nil -> ["postgres", "postgres"]
          info ->
            case String.split(info, ":", parts: 2) do
              [u, p] -> [URI.decode(u), URI.decode(p)]
              [u] -> [URI.decode(u), ""]
            end
        end

      [
        hostname: uri.host || "localhost",
        port: uri.port || 5432,
        username: username,
        password: password,
        database: String.trim_leading(uri.path || "/hackatec", "/")
      ]

    _ ->
      [
        hostname: System.get_env("PGHOST") || System.get_env("POSTGRES_HOST") || "localhost",
        port: String.to_integer(System.get_env("PGPORT") || System.get_env("POSTGRES_PORT") || "5432"),
        username: System.get_env("PGUSER") || System.get_env("POSTGRES_USER") || "postgres",
        password: System.get_env("PGPASSWORD") || System.get_env("POSTGRES_PASSWORD") || "postgres",
        database: System.get_env("PGDATABASE") || System.get_env("POSTGRES_DB") || "hackatec"
      ]
  end

config :rtls, RtlsWeb.Endpoint,
  http: [ip: {0, 0, 0, 0}, port: port],
  secret_key_base: secret_key_base,
  check_origin: false,
  server: true

config :rtls,
  jwt_secret: System.get_env("JWT_SECRET") || "produccion",
  postgres_opts: postgres_opts
