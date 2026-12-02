"""Fixed synthetic user-interaction dataset; no external images or credentials."""
import hashlib
import struct
import zlib
from dataclasses import dataclass


@dataclass(frozen=True)
class DemoUser:
    key: str
    name: str
    custom_avatar: bool

    @property
    def email(self):
        return f"{self.key}@example.test"


USERS = (
    DemoUser("alex.morgan", "Demo Alex Morgan", True),
    DemoUser("sarah.chen", "Demo Sarah Chen", True),
    DemoUser("marcus.reed", "Demo Marcus Reed", False),
    DemoUser("emma.laurent", "Demo Emma Laurent", True),
    DemoUser("daniel.brooks", "Demo Daniel Brooks", False),
    DemoUser("olivia.wells", "Demo Olivia Wells", True),
    DemoUser("noah.patel", "Demo Noah Patel", True),
    DemoUser("maya.singh", "Demo Maya Singh", True),
)
A, B, C, D, E, F, G, H = (user.key for user in USERS)
# Direction is requester -> recipient. Marcus is initially unrelated to all.
ACCEPTED = (
    (A, B), (A, F), (A, G), (B, D), (B, E),
    (B, H), (D, F), (D, H), (E, G), (F, H),
)
PENDING = ((D, A), (A, E), (H, A), (G, B))
# Alternate senders, starting with the first participant.
CONVERSATIONS = (
    (A, B, (
        "Hi Sarah! Ready for the platform demo?",
        "Yes, the dashboard is looking good.",
        "I will show the topology and incident workflow.",
        "Great, I can demonstrate the messaging features.",
        "We should also check the mobile layout.",
        "Sounds good. See you at the demo!",
    )),
    (A, F, (
        "Hi Olivia, did you review the monitoring dashboard?",
        "Yes, I checked the collector metrics.",
        "Can we compare the service dependencies?",
        "Sure, the topology view is useful for that.",
        "Thanks for checking!",
        "Happy to help.",
    )),
    (B, H, (
        "Hi Maya, are you joining the rehearsal?",
        "Yes, I am available this afternoon.",
        "Let's try the incident scenario together.",
        "I will open the dashboard on my laptop.",
        "Perfect, we can compare what we see.",
        "Ready when you are!",
    )),
    (D, F, (
        "Hi Olivia, I updated my profile.",
        "Nice! I can see your new avatar.",
        "Can you send me a message during the demo?",
        "Of course, we can test live delivery.",
        "Thanks, that will be useful.",
        "No problem!",
    )),
)
EXPECTED = {
    "users": 8, "custom_avatars": 6, "default_avatars": 2,
    "accepted": 10, "pending": 4, "conversations": 4, "messages": 24,
}


def avatar_png(key):
    """Generate a deterministic, symmetric 96px PNG using only stdlib."""
    digest = hashlib.sha256(key.encode("ascii")).digest()
    color = bytes(45 + channel % 125 for channel in digest[:3])
    background = bytes((232, 238, 246))
    pixels = bytearray()
    for y in range(96):
        pixels.append(0)  # PNG filter: None
        for x in range(96):
            col, row = (x - 8) // 16, (y - 8) // 16
            active = (0 <= row < 5 and 0 <= col < 5
                      and digest[3 + row * 3 + min(col, 4 - col)] % 2)
            pixels.extend(color if active else background)

    def chunk(kind, payload):
        return (struct.pack(">I", len(payload)) + kind + payload
                + struct.pack(">I", zlib.crc32(kind + payload) & 0xffffffff))

    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", 96, 96, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(pixels))
            + chunk(b"IEND", b""))
