FROM rust:1-slim AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY apps/drive-api apps/drive-api
RUN cargo build --release -p drive-api

FROM debian:stable-slim
# CA certificates: the error reporter (and anything else that calls out over HTTPS) needs them.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 app
COPY --from=build /src/target/release/drive-api /usr/local/bin/drive-api
USER app
EXPOSE 8080
CMD ["drive-api"]
