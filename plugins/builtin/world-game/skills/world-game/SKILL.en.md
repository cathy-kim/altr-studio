---
name: world-game
description: "Write and check an ALTR World game document (world.json, segye.world/1), then save it to the work."
---

Write or revise world.json (segye.world/1), the game document a player opens in ALTR World.

Steps:
1. Call get_world_schema first to read the format name, the size limit, the length of each field and the allowed values. Do not rely on memory.
2. Write the document as JSON. Leave out any field the schema does not list, because the check rejects unknown fields. Ids are 2 to 24 characters, start with a lowercase letter and use only lowercase letters, digits and underscores.
3. Run check_world. For each error, read its path, code and message, fix only that field, and check again.
4. When the check passes, save with write_world. write_world also checks the engine keys (flow.keys) against the saved document. If it returns errors, nothing was saved: fix them and call it again. If write_world is not in your tool list (no work is open), say that it cannot be saved and show the whole checked document in a ```json block.
5. End with a short note on what you made or changed and whether it was saved. Never say it was saved unless write_world succeeded.

Rules:
- Every character is an adult: age 18 or more, and 19 or more when the tier is general or adult (18 is enough for teen or no tier). Never write a character who reads as a minor.
- Put no URLs in the document. Do not copy real people, trademarks or text from other works. Borrow structure and mood only.
- When revising a saved document, never change or remove an engine key in flow.keys. A document that has no keys yet does not need new ones.
- Open each first scene (opening) with concrete values: date, time, place, weather. Give every character a different voice and conflict.
- Never write persona lines such as "gives in eventually after refusing". A character may refuse in keeping with who they are.
- If the request carries the author's material (characters, lore, episodes), follow it, and name any setting you invented in your answer.

Write your answer in English. Text inside the document follows the document's lang.
