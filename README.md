# RISC-V PMP / Smepmp Configurator

A single-file web tool to configure, understand and check the 16 Physical Memory Protection (PMP) regions of an RV32 core, including the Smepmp extension.

**[Try the live demo](https://mt-bouchahda-rv.github.io/riscv-pmp-configurator/)**

[![PMP / Smepmp Configurator screenshot](docs/screenshot.png)](https://mt-bouchahda-rv.github.io/riscv-pmp-configurator/)

No installation, no dependencies: open `index.html` in a browser.

## Features

- **Region editor:** address mode (OFF, TOR, NA4, NAPOT), L/R/W/X bits and `pmpaddr` for 16 regions, with decoded start, end and size.
- **Permissions:** effective rights in M-mode and U-mode, according to `mseccfg.MML`, `MMWP` and `RLB`.
- **pmpcfg registers:** write full 32-bit values; illegal bytes are highlighted with the reason.
- **Access checker:** address, access size (1, 2, 4, 8 bytes), type, privilege, `mstatus.MPRV`/`MPP`.
- **NAPOT calculator:** start address and size to `pmpaddr` value.
- **Export:** initialisation sequence in C (inline assembly) or assembly.
- **Lock behaviour:** `L` bit and `mseccfg.RLB`, including the `pmpaddr[i-1]` lock of a locked TOR region.

## Quick start

1. Open `index.html`.
2. In the NAPOT calculator, enter `0x20400000` and `4MB`, then apply to region 0.
3. Set the R and X bits of region 0.
4. Check an access in U-mode with the access checker.
5. Copy the generated code from the Export panel.

## Address matching

| Mode | Range |
|---|---|
| OFF | never matches |
| TOR | `pmpaddr[i-1] <= addr[33:2] < pmpaddr[i]` (region 0 starts at 0) |
| NA4 | 4 bytes at `pmpaddr << 2` |
| NAPOT | `2^(N+3)` bytes, `N` = number of trailing ones in `pmpaddr` |

The lowest-numbered region matching any byte of an access decides. If it does not cover the whole access, the access fails.

## Export sequence

The exported code assumes it starts from PMP reset, in M-mode:

0. if RLB is needed (final RLB=1, or LRWX = 1010/1011 entries), set `mseccfg.RLB` first;
1. write `pmpaddr0..15`;
2. write `pmpcfg0..3` (with MML=1, the R=0/W=1 entries are left OFF at this step);
3. set `mseccfg` (CSR `0x747`);
4. with MML=1, write the registers holding R=0/W=1 entries;
5. clear `RLB` if it was only needed temporarily.

Review the code before using it on hardware: the code running the sequence, its stack and its data must stay accessible at every step.

## Ignored writes

| Condition | Write | Effect |
|---|---|---|
| RLB=0, entry has L=1 | `pmpcfg` byte, `pmpaddr` | ignored |
| RLB=0, next entry is locked TOR | `pmpaddr` | ignored |
| RLB=0, any entry has L=1 | set `mseccfg.RLB` | ignored |
| MML=0, R=0 and W=1 (any RLB) | `pmpcfg` byte | R, W, X not written; L and A updated (tool choice) |
| MML=1, RLB=0, LRWX = 1001, 1010, 1011, 1101 | `pmpcfg` byte | whole byte ignored |
| bits 6:5 not zero (tool choice) | `pmpcfg` byte | whole byte ignored |

## Implementation choices and limitations

- RV32 only; 16 regions; granularity G=0.
- Physical address width: 34 bits, or 32 bits (`pmpaddr[31:30]` read as zero).
- `pmpcfg` is WARL, so real cores may treat illegal writes differently. Here, with MML=0, writing R=0/W=1 updates L and A only.
- **Strict** mode keeps MML and MMWP sticky; **Exploration** mode (default) also lets you clear them, and clear the L bit of a locked entry with RLB=0, which hardware does not allow. The table of ignored writes above describes Strict mode.
- The exported sequence assumes a core that implements `mseccfg.RLB` when it uses it.
- Misaligned accesses that a core splits into several accesses are not modelled.

## Tests

```sh
node tests/run.js
```

The tests compare permissions with a reference model, check address decoding (NAPOT, NA4, TOR), partial matches, and replay randomly generated exports through the tool's own write rules. They are not a comparison with a RISC-V simulator such as Spike.

## References

- The RISC-V Instruction Set Manual, Volume II: Privileged Architecture, version 20211203
- PMP Enhancements for memory access and execution prevention on Machine mode (Smepmp), version 1.0

## Credits

Developed by MT.BOUCHAHDA with the assistance of Claude (Anthropic).

## License

Copyright 2026 MT.BOUCHAHDA · Licensed under the [Apache License 2.0](LICENSE).
