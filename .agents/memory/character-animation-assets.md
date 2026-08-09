---
name: Character animation assets
description: Durable guidance for using the project's replaceable character sprite sequences.
---

Character animation assets are stored as transparent, numbered PNG sequences by state and cardinal direction. Runtime animation should preload all frames and advance the frame index from the same requestAnimationFrame loop that handles movement, so direction changes are immediate and movement never depends on image-load timing.

**Why:** Swapping unpreloaded `<img>` sources from a separate interval made direction changes feel delayed and caused running animation frames to appear static while assets were loading.

**How to apply:** When replacing the character, preserve the state/direction/frame naming convention or update the single sprite path builder and preload list together.