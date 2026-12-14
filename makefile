# Repository prefix, including the namespace; do not include a URL scheme.
IMAGE_REGISTRY ?= docker.io/library
export IMAGE_REGISTRY

COMPOSE = docker-compose -f docker-compose.yaml
WARN_APP = @printf '%s\n' 'WARNING: argus_backend_app will be cleared and replaced. Pause all Prefect workers using it first.'

.PHONY: build build-backend build-frontend redeploy clean clean-rebuild logs stop start restart
build:
	$(WARN_APP)
	$(COMPOSE) build backend backend-app-init frontend
	$(COMPOSE) stop backend
	$(COMPOSE) up -d db
	$(COMPOSE) run --rm --no-deps backend-app-init
	$(COMPOSE) up -d --no-deps --force-recreate backend frontend

# Partial updates require the other services to be running already.
build-backend:
	$(WARN_APP)
	$(COMPOSE) build backend backend-app-init
	$(COMPOSE) stop backend
	$(COMPOSE) run --rm --no-deps backend-app-init
	$(COMPOSE) up -d --no-deps --no-build --force-recreate backend

build-frontend:
	$(COMPOSE) build frontend
	$(COMPOSE) up -d --no-deps --no-build --force-recreate frontend

redeploy:
	$(WARN_APP)
	$(COMPOSE) down && $(COMPOSE) up --build -d

clean:
	$(COMPOSE) down --volumes --rmi all

clean-rebuild:
	$(WARN_APP)
	$(COMPOSE) down --volumes --rmi all && $(COMPOSE) up --build -d

logs:
	$(COMPOSE) logs -f

stop:
	$(COMPOSE) stop

# Resume application services only; never restart the destructive initializer.
start:
	$(COMPOSE) start db backend frontend

restart:
	$(COMPOSE) restart db backend frontend
