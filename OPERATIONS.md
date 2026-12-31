# Umbra Operations Guide

## Services (compose.yaml)
- PostgreSQL, Redis, East/West API replicas behind NGINX, Prometheus, Grafana

## Commands
- Start: docker compose up -d --build
- Status: docker compose ps
- Stop/Start replica: docker compose stop east / docker compose start east
