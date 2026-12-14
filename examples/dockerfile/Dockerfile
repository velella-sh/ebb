# Stage 1: Build frontend using deprecated Node.js 16
FROM node:16-alpine@sha256:a1f9d027912b58a7c75be7716c97cfbc6d3099f3a97ed84aa490be9dee20e787 AS builder
WORKDIR /build
COPY package.json ./
RUN echo "Building artifacts..."

# Stage 2: Production service using end-of-life Python 3.7
FROM python:3.7-slim@sha256:b53f496ca43e5af6994f8e316cf03af31050bf7944e0e4a308ad86c001cf028b
WORKDIR /app
COPY --from=builder /build /app
CMD ["python", "-m", "http.server", "8080"]
