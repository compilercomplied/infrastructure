FROM --platform=$BUILDPLATFORM data.forgejo.org/oci/golang:1.26-alpine3.24 AS build

ARG TARGETOS
ARG TARGETARCH
WORKDIR /src
RUN apk add --no-cache git

ADD --checksum=sha256:d3ffdb586c8ea16cf2c18e68cdee9cf66dbc31a2a08e651987ab64df17b48170 https://code.forgejo.org/forgejo/runner/archive/v13.3.0.tar.gz /tmp/runner.tar.gz
COPY request-key.patch /tmp/request-key.patch
RUN tar -xzf /tmp/runner.tar.gz --strip-components=1 && git apply /tmp/request-key.patch
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS="$TARGETOS" GOARCH="$TARGETARCH" go build -tags 'netgo osusergo' \
    -ldflags '-s -w -X code.forgejo.org/forgejo/runner/v13/internal/pkg/ver.version=v13.3.0+homelab.1' \
    -o /out/forgejo-runner .

FROM code.forgejo.org/forgejo/runner:13.3.0
COPY --from=build /out/forgejo-runner /bin/forgejo-runner
LABEL org.opencontainers.image.version="13.3.0-homelab.1" \
      org.opencontainers.image.source="https://git.gdario.dev/home/homelab-iac"
