"""Read-only Docker image and application container inventory.

This captures evidence, not permission to deploy. Configuration drift, service
readiness and protected infrastructure must be checked independently.
"""
from contextlib import contextmanager
from dataclasses import dataclass
import json
import os
from pathlib import Path
import sys

if __package__:
    from . import bootstrap_update_identity as identity
else:
    import bootstrap_update_identity as identity


class InventoryError(RuntimeError):
    pass


@dataclass(frozen=True)
class ServiceInventory:
    service: str
    base_image_id: str
    platform: str
    container: identity.Container | None
    running_image: identity.Image | None
    tagged_image: identity.Image | None


def decode(blob):
    try:
        return json.loads(blob)
    except (ValueError, TypeError, UnicodeError):
        raise InventoryError("Invalid Docker inventory response") from None


def image_tags(read, references):
    """Resolve exact local tags only; absence requires a successful listing."""
    references = set(references)
    result = {}
    try:
        rows = read("image", "ls", "--all", "--no-trunc", "--format", "{{json .}}").splitlines()
        for row in rows:
            item = decode(row)
            if not isinstance(item, dict):
                raise InventoryError("Invalid Docker image list entry")
            repository, tag = item.get("Repository"), item.get("Tag")
            if not isinstance(repository, str) or not isinstance(tag, str):
                raise InventoryError("Invalid Docker image tag entry")
            reference = f"{repository}:{tag}"
            if reference not in references:
                continue
            image = item.get("ID")
            if not identity.image_id(image) or (reference in result and result[reference] != image):
                raise InventoryError("Ambiguous local image reference")
            result[reference] = image
    except (AttributeError, TypeError, UnicodeError):
        raise InventoryError("Invalid Docker image listing") from None
    return result


def inspect_id(read, image, *, reference=None):
    if not identity.image_id(image):
        raise InventoryError("Immutable image ID required")
    items = decode(read("image", "inspect", image))
    if (not isinstance(items, list) or len(items) != 1 or not isinstance(items[0], dict)
            or items[0].get("Id") != image):
        raise InventoryError("Image ID inspection differs from inventory")
    item = items[0]
    if reference is not None:
        tags = item.get("RepoTags")
        if not isinstance(tags, list) or reference not in tags:
            raise InventoryError("Local image tag changed during inspection")
    return item


def base_identity(read, image, reference):
    item = inspect_id(read, image, reference=reference)
    if item.get("Os") != "linux" or item.get("Architecture") not in ("amd64", "arm64"):
        raise InventoryError("Unsupported local base image platform")
    return image, f"linux/{item['Architecture']}"


def capture_service(service, *, base_reference, read, get_container, verify_container):
    """Collect a guarded snapshot using read-only Docker calls.

    Callers must provide the reviewed base reference and existing service guard.
    Raw Docker output stays internal; only IDs, fingerprints and state escape.
    """
    reference = identity.canonical_image(service)
    refs = {reference, base_reference}
    tags = image_tags(read, refs)
    if base_reference not in tags:
        raise InventoryError("Required base image is not available locally")
    base, platform = base_identity(read, tags[base_reference], base_reference)
    tagged = None
    if reference in tags:
        tagged = identity.inspect_image(inspect_id(read, tags[reference], reference=reference), service)
    item = get_container(service)
    container = running = None
    if item is not None:
        verify_container(service, item)
        container = identity.inspect_container(item, service)
        running = identity.inspect_image(inspect_id(read, container.image), service)
    if image_tags(read, refs) != tags:
        raise InventoryError("Local image references changed during inspection")
    current = get_container(service)
    if current is not None:
        verify_container(service, current)
        current = identity.inspect_container(current, service)
    if current != container:
        raise InventoryError("Application container changed during inspection")
    return ServiceInventory(service, base, platform, container, running, tagged)


@contextmanager
def legacy_module_path():
    """Use the existing script-style bootstrap imports in package callers too.

    These helpers import each other by top-level name. Keep the trusted script
    directory first for the complete synchronous call, then restore sys.path.
    """
    original = sys.path[:]
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    try:
        yield
    finally:
        sys.path[:] = original


def capture_local(service):
    """Use the project's existing guards; never run temporary containers."""
    with legacy_module_path():
        return _capture_local(service)


def _capture_local(service):
    import bootstrap_backend as backend
    import bootstrap_frontend as frontend
    import bootstrap_postgres as pg
    import bootstrap_support_services as support
    import bootstrap_update_fingerprint as fingerprints

    if os.geteuid() == 0 or any(os.environ.get(k) for k in ("DOCKER_HOST", "DOCKER_CONTEXT")):
        raise InventoryError("Use the ordinary user and local Docker context without overrides")

    def read(*args):
        return pg.call(["docker", *args], timeout=30)

    endpoint = decode(read("context", "inspect", "--format", "{{json .Endpoints.docker}}"))
    if not isinstance(endpoint, dict) or endpoint.get("Host") != "unix:///var/run/docker.sock":
        raise InventoryError("Expected local Docker Unix socket")

    def get_container(name):
        return pg.exact_container(f"{identity.PROJECT}-{name}-1")

    def verify_container(name, item):
        if name == "backend":
            backend.verify_identity(item)
        elif name == "frontend":
            frontend.verify_identity(item)
        else:
            support.verify_identity(name, item)

    contract = fingerprints.contract_for(service)
    return capture_service(service, base_reference=contract.base, read=read,
                           get_container=get_container, verify_container=verify_container)
