FROM postgres:16-alpine

# Configurar localización por defecto en UTF-8
ENV LANG=en_US.utf8

# Copiar esquema y datos semilla para ejecutarse automáticamente al inicializar el volumen
COPY schema_postgresql.sql /docker-entrypoint-initdb.d/01-schema.sql
COPY seed_postgresql.sql /docker-entrypoint-initdb.d/02-seed.sql

EXPOSE 5432
