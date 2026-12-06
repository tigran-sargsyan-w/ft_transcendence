"""Pure image identity and update decisions for reviewed application services.

No Docker commands or writes. A caller must supply independently verified
runtime configuration and container provenance; a matching tag is not proof.
"""
from dataclasses import dataclass
from enum import Enum
import re


SERVICES = ("collector", "graph-engine", "backend", "frontend")
PROJECT = "transcendence-app-dev"
PREFIX = "io.transcendence.build."
SCHEMA = "1"


class IdentityError(ValueError):
    pass


class Drift(str, Enum):
    MATCH = "match"
    CHANGED = "changed"
    UNKNOWN = "unknown"


class Action(str, Enum):
    KEEP = "KEEP"
    BUILD_RECREATE = "BUILD_RECREATE"
    RECREATE = "RECREATE"
    BLOCK = "BLOCK"


def digest(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value) is not None


def image_id(value):
    return isinstance(value, str) and value.startswith("sha256:") and digest(value[7:])


def canonical_image(service):
    if service not in SERVICES:
        raise IdentityError("Unsupported update service")
    return f"{PROJECT}-{service}:latest"


@dataclass(frozen=True)
class Image:
    id: str
    platform: str
    fingerprint: str | None


@dataclass(frozen=True)
class Container:
    id: str
    image: str
    running: bool
    health: str


@dataclass(frozen=True)
class Decision:
    service: str
    action: Action
    reason: str
    old_image: str | None = None
    desired_image: str | None = None


def inspect_image(item, service):
    """Extract only public identity fields; partial/foreign metadata is invalid."""
    canonical_image(service)
    if not isinstance(item, dict) or not image_id(item.get("Id")):
        raise IdentityError("Invalid image inspection")
    os_name, arch = item.get("Os"), item.get("Architecture")
    if os_name != "linux" or arch not in ("amd64", "arm64"):
        raise IdentityError("Unsupported image platform")
    config = item.get("Config")
    if not isinstance(config, dict):
        raise IdentityError("Invalid image configuration")
    labels = config.get("Labels")
    if labels is None:
        labels = {}
    if not isinstance(labels, dict) or any(not isinstance(k, str) for k in labels):
        raise IdentityError("Invalid image metadata")
    metadata = {k: v for k, v in labels.items() if k.startswith(PREFIX)}
    if not metadata:
        return Image(item["Id"], f"{os_name}/{arch}", None)
    if (set(metadata) != {PREFIX + k for k in ("schema", "service", "fingerprint")}
            or metadata[PREFIX + "schema"] != SCHEMA
            or metadata[PREFIX + "service"] != service
            or not digest(metadata[PREFIX + "fingerprint"])):
        raise IdentityError("Unrecognized or inconsistent build metadata")
    return Image(item["Id"], f"{os_name}/{arch}", metadata[PREFIX + "fingerprint"])


def inspect_container(item, service):
    """Call only after the existing service-specific identity guard passes."""
    expected = canonical_image(service)
    if not isinstance(item, dict) or not digest(item.get("Id")) or not image_id(item.get("Image")):
        raise IdentityError("Invalid container inspection")
    config, state = item.get("Config"), item.get("State")
    if not isinstance(config, dict) or not isinstance(state, dict):
        raise IdentityError("Invalid container configuration or state")
    if (item.get("Name") != f"/{PROJECT}-{service}-1"
            or config.get("Image") not in (expected, expected.removesuffix(":latest"))):
        raise IdentityError("Unexpected application container identity")
    running = state.get("Running")
    status = state.get("Status")
    if type(running) is not bool or not isinstance(status, str):
        raise IdentityError("Invalid container state")
    if running != (status == "running"):
        raise IdentityError("Inconsistent or transitional container state")
    if any(state.get(key) is not False for key in ("Paused", "Restarting", "Dead", "OOMKilled")):
        raise IdentityError("Untrusted container state")
    health = state.get("Health")
    if health is None:
        health = "none"
    elif isinstance(health, dict) and health.get("Status") in ("healthy", "unhealthy", "starting"):
        health = health["Status"]
    else:
        raise IdentityError("Invalid container health")
    return Container(item["Id"], item["Image"], running, health)


def decide(service, *, desired, platform, container, running_image, tagged_image, drift, ready):
    """Plan one existing service. Never authorize recovery or config changes.

    ``ready`` is an independent readiness result, not Docker's Running flag.
    Image objects must come from immutable-ID inspection, not tag strings.
    """
    canonical_image(service)
    if not digest(desired) or platform not in ("linux/amd64", "linux/arm64"):
        raise IdentityError("Invalid desired build identity")

    def block(reason):
        return Decision(service, Action.BLOCK, reason)

    if drift is not Drift.MATCH:
        return block("Runtime configuration changed or unverified")
    if container is None:
        return block("Existing trusted container required")
    if (running_image is None or running_image.id != container.image
            or running_image.platform != platform):
        return block("Running image identity unverified")
    if not container.running or ready is not True or container.health not in ("none", "healthy"):
        return block("Existing service requires recovery or readiness review")
    if tagged_image is not None and tagged_image.platform != platform:
        return block("Canonical image platform differs")
    if (tagged_image is not None and tagged_image.id == running_image.id
            and tagged_image != running_image):
        return block("Inconsistent image inventory")
    # KEEP requires both the current runtime and canonical image to agree.
    # Do not silently restore or overwrite a moved/deleted canonical tag.
    if running_image.fingerprint == desired:
        if tagged_image is None or tagged_image.id != running_image.id:
            return block("Canonical image identity differs from current desired runtime")
        return Decision(service, Action.KEEP, "Desired image already running", container.image, tagged_image.id)
    if tagged_image is not None and tagged_image.fingerprint == desired:
        return Decision(service, Action.RECREATE, "Desired image already built", container.image, tagged_image.id)
    reason = "Legacy image lacks build metadata" if running_image.fingerprint is None else "Build inputs changed"
    return Decision(service, Action.BUILD_RECREATE, reason, container.image)
