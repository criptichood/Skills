# Models, instructions, and trade scope

## Models

Three models. Argon is the default and the first card. It carries a Default mark even when another card is selected.

| Order | Name | Mark |
| --- | --- |
| 1 | Argon | Deep Reasoning, and Default |
| 2 | Carbon | Max Reasoning |
| 3 | Hydrogen | Fast Multimodal |

The label is Analysis Model (Optional), with the same help control used on Project Location. The help says:

- Argon is already selected, so the user can leave it.
- The models differ in how deeply they reason.
- If one is busy, the request tries another of the three.
- Choose a different model only when that reasoning level is wanted.

Unknown or retired model ids resolve to Argon. A saved job that named an older model opens on Argon.

Fallback order, excluding the model the user asked for, two deep:

- Argon tries Hydrogen, then Carbon.
- Hydrogen tries Argon, then Carbon.
- Carbon tries Argon, then Hydrogen.

Retry a busy, overloaded, or timed-out call. Do not retry a billing or auth failure.

## Instructions

Custom instructions are optional. They tell the run what to skip, add, or focus on. A trade preset may write an instruction. Clearing back to All Trades clears that preset instruction.

## Companion suggestions

Off by default, and the row says so. On, the run may add materials the file does not list but a trade usually needs (gutters with roofing, flashing, fasteners). Tag those lines as suggestions. Cap them. The user can add lines after the estimate exists, so the switch is not required.

## Trade presets

All trades start included. A preset excludes the rest and can write an instruction.

| Preset | Keeps |
| --- | --- |
| All Trades | Every trade. Clears a preset instruction. |
| Core 4 Trades | Lumber and framing, structural fasteners, drywall, electrical. |
| No Electrical | Every trade except electrical. |
| Roofing Only | Roofing, flashing, shingles or metal, gutters. |
| Concrete Only | Slab, foundations, reinforcing, flatwork. |

The user can still exclude or include a single trade after a preset. That selection becomes custom.

List trades in schedule order, general first and finishes last. Do not sort the takeoff or its chart by dollar size or by CSI number.
