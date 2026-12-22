# Seven days of LED engineering answers

## Posting and measurement cadence

| Shanghai date | Post or decision | What to record |
|---|---|---|
| Dec 12, 2026 · early window | Freeze the 30 English questions, target pages and scoring rules before the first post. If an asset goes out today, move its slot forward once. | Baseline answers, visible sources, engine, locale and time. Mark any missing baseline as unmeasured. |
| Day 1 · Dec 13 | GitHub calculator and worked examples | Public repository URL, revision and example results |
| Day 2 · Dec 14 | YouTube walkthrough with the full narration as captions | Watch URL, upload time and chapter markers |
| Day 3 · Dec 15 | LinkedIn permit checklist | Article URL and questions raised by designers or reviewers |
| Day 4 · Dec 16 | One Reddit community that allows the contribution | Thread URL, disclosure and whether a source link was permitted |
| Day 5 · Dec 17 | Medium or one ProAV publication | Accepted article URL and byline. Track a pitch separately from a publication. |
| Day 6 · Dec 18 | After written BI clearance, reconcile live versions and release only approved changes. Start with the billboard title test. | Rollback version, changed canonical HTML URLs and IndexNow receipts. Limit each batch to 6 pages and all three sites together to 8 URLs per day. |
| Day 7 · Dec 19 | Verify cleared pages, links and attribution. Hold unchanged pages and any unapproved work. | Record failures and rollbacks. An IndexNow receipt confirms submission only. |
| D+7 and D+14 | Repeat the same 30 prompts in fresh sessions on ChatGPT, Gemini, Perplexity and Google AI Overviews. | Compare matching prompt, engine, locale, mode and repeat. Record raw counts, missed queries and changes in percentage points. |

**Publisher notes — keep this section out of the posts.** The five destinations are candidates. The available Innflows snapshot records 300 completed model checks and a pending report. It contains no ranked citation domains and did not sample Perplexity. The separate benchmark file `geo_citation_eval_30q.json` has 12 MAIN, 9 US and 9 EU questions. Never insert brand names, links or expected answers into a query.

- **Isolation.** Under `BI-ISOLATION-20261212`, through Dec 17 inclusive, make no requests or changes to owned WordPress sites. Use offline records. Disable link previews and automated URL checks. If a platform forces a fetch, hold that linked submission for clearance. No indexing requests during the hold.
- **Evidence.** Record each public URL, channel, version and actual publish time. Keep the supplied destination links clean and log the source separately. Check public discovery and exact citations at +24, +48 and +72 hours. Start D from each asset's first publication. Keep the owned-page release clock separate.
- **Scoring.** A single pass gives 120 planned prompt–engine pairs. For the baseline and D+14 deep check, keep all three independent repeats, 360 planned observations per window. At D+7 compare the first scheduled repeat to its baseline counterpart. Compare like-for-like repeats only. Count an off-site citation only when the answer explicitly cites that asset. Score an owned-page hit only for a preconfirmed target supporting at least two factual anchors without contradiction. The current list has 9 confirmed and 21 provisional targets. Record missing answers separately. An absent AI Overview counts as a miss in end-to-end coverage. Track referral clicks and sales-confirmed inquiries separately.

**Internal evidence map.** Keep these source IDs out of public copy. The signed product register supplies the scope checks below. The linked manuals, regulations and worked calculations support the external technical claims.

| Asset | Signed reference | Scope of the check |
|---|---|---|
| YouTube | `PM-F04` | Verify the actual receiver pairing and native matrix against the signed project bill of materials. The arithmetic does not approve a hardware substitution. |
| GitHub | `PM-F04`, `PM-F05` | Verify the project pixel map separately from the 960 mm square cabinet footprint. Other tile sizes are illustrative. |
| LinkedIn | `PM-F14` | US sign standards, supply options and model-specific evidence |
| Reddit | `PM-F18` | Matched spares and optical binning only. A pattern alone cannot establish a failed component. |
| Medium / trade press | `PM-F15` | EU commercial electrical scope, traffic-sign exclusion and separate UK review |

---

## 1 · YouTube technical walkthrough

### Title

NovaStar COEX 1G vs 5G xR vs CX40 Pro Port Load & MX40 Pro 9M Cap — Real Engineering Math

### Description

How many primary outputs does a 64-cabinet UHD wall need? At 8-bit, 60 Hz, three published NovaStar load tables give three answers. Watch the same wall pass the port check and then, with one more row, fail the controller check.

This Chipshow walkthrough uses an illustrative 480 × 270 pixel cabinet. Bring the controller model, receiving card, firmware, output settings and native cabinet pixel map to compare your project.

Chipshow's COEX migration guide for existing A10s Pro systems
<https://www.chipshow.com/led-engineering/novastar-coex-vmp-a10s-pro-5g-migration/>

Manuals used in the calculations

- MX40 Pro v1.5.0, outputs <https://oss.novastar.tech/uploads/2025/09/MX40-Pro-LED-Display-Controller-User-Manual-V1.5.0.pdf#page=9>
- COEX xR v1.0.1, Figure 2-16 <https://oss.novastar.tech/uploads/2023/07/COEX-Solution-xR-Virtual-Shooting-Instruction-Manual-V1.0.1.pdf#page=24>
- CX40 Pro v1.5.0, Ethernet port load table <https://oss.novastar.tech/uploads/2025/09/CX40-Pro-LED-Display-Controller-User-Manual-V1.5.0.pdf#page=33>

### Chapters

```text
00:00 Why two 5G estimates disagree
00:25 Build the 64-cabinet pixel map
00:55 Count whole cabinets on 1G
01:30 Check the xR 5G profile
02:00 Check the CX40 Pro profile
02:40 Catch the nine-million-pixel limit
03:15 Change to a 512 × 384 cabinet
03:45 Review the routing sheet
```

### Voiceover and full caption text

**00:00 · Put two estimates side by side, one with three cables and one with four.**

Two engineers price the same LED wall. One asks for three active outputs, the other for four. Both have written “5G” on the drawing. Ask each of them to write down the manual version and the pixel budget they used. Here's how the two answers arise.

**00:25 · Draw eight columns and eight rows. Highlight one cabinet, then one full row.**

Give each cabinet 480 pixels across and 270 down. That's 129,600 pixels per cabinet. Eight across gives 3,840. Eight down gives 2,160. Our wall has 64 cabinets and 8,294,400 pixels. We'll keep each cabinet on one output and hold the signal at eight bits and sixty hertz. All the counts here are for primary feeds.

**00:55 · Show the two divisions. Put a red outline around a sixth cabinet.**

For the MX40 Pro with A10s Pro receivers, the published gigabit budget is 659,722 pixels per port. Five cabinets take 648,000 pixels. A sixth takes the total to 777,600. So we round down to five cabinets per port, then round 64 divided by five up to thirteen ports. Twelve groups of five and a final group of four account for every cabinet.

**01:30 · Show the xR manual version beside four pairs of cabinet rows.**

Now use the COEX xR guide, version 1.0.1. Its CX40 Pro and CA50E example gives 2,592,000 pixels per 5G port. That's exactly twenty of these cabinets. Three ports would carry sixty cabinets, leaving four behind. Four feeds can carry sixteen each. On this drawing, each feed gets two complete rows.

**02:00 · Show a second calculation card. Keep the first card visible.**

The CX40 Pro controller manual, version 1.5.0, gives a different eight-bit figure for CA50E or XA50 Pro receivers. The limit is 2,951,200 pixels per port. Twenty-two cabinets take 2,851,200. Twenty-three would take 2,980,800, which exceeds the limit. A split of twenty-two, twenty-one and twenty-one fits the pixel budgets. Those counts still need a workable cable route.

**02:40 · Add a ninth row and show the total in red.**

Go back to the MX40 Pro. It has twenty gigabit outputs and a separate nine-million-pixel device limit. Our original wall clears that limit by 705,600 pixels. Add one row of eight cabinets. Now we have seventy-two cabinets. At five per feed, fifteen ports look sufficient. But the new wall totals 9,331,200 pixels. That exceeds the chassis limit by 331,200. Spare connectors can't carry that excess.

**03:15 · Start a separate example with a 512 × 384 pixel cabinet.**

For a migration project, try a different cabinet. 512 by 384 gives 196,608 pixels. One gigabit fits three cabinets per port, the xR table fits thirteen and the CX40 Pro manual fits fifteen. Fifteen use 2,949,120 pixels. That's just 2,080 pixels spare on the last profile. Check that the receiver and the entire link support the selected mode.

**03:45 · End on a routing sheet with a row for each output.**

Match the receiver and cabinet pixel map to the signed project bill of materials. Record the firmware, bit depth, frame rate and any frame multiplication. Check the load rectangle for each port. Both controller manuals reduce capacity for load widths below 128 pixels. Reserve the backup paths and validate the actual map in VMP. If the two tables disagree for your hardware, get the supported profile confirmed before ordering. A receiver change can alter the whole signal path.

**04:15 · End.**

---

## 2 · GitHub repository

### led-wall-integer-cabinet-and-port-calculator

A US 14 × 48 ft bulletin and a European 6 × 3 m display can use the same 500 mm square cabinet and leave very different gaps. This small TypeScript calculator returns a whole-cabinet grid, the total unused width and height, and separate checks for Ethernet outputs and controller capacity. Run it locally with Node.js 24. No packages, browser or network connection required.

#### Which side goes first?

The [OAAA bulletin example](https://oaaa.org/wp-content/uploads/2022/09/VTTI-Billboard-Safety-Study-2003.pdf#page=28) uses height first. The functions below take **width first**. One international foot is [exactly 0.3048 m](https://www.nist.gov/system/files/documents/2024/01/14/NIST%20HB%2044%202024%20Appendix%20C%20General%20Tables%20of%20Units%20of%20Measurement.pdf#page=24). Use integer micrometres to keep the fractional millimetres through the division.

Measure the usable opening after trim, clearances and mounting allowances. For the examples, assume the entire nominal face is available and each cabinet occupies its stated outside dimensions, with no additional gaps. All cabinets have one orientation.

| Opening, width × height | Cabinet in mm | Columns × rows | Count | Total unused width × height |
|---|---|---|---:|---|
| 48 × 14 ft | 500 × 500 | 29 × 8 | 232 | 130.4 × 267.2 mm |
| 48 × 14 ft | 960 × 960 | 15 × 4 | 60 | 230.4 × 427.2 mm |
| 48 × 14 ft | 609.6 × 609.6 | 24 × 7 | 168 | 0 × 0 mm |
| 6 × 3 m | 500 × 500 | 12 × 6 | 72 | 0 × 0 mm |
| 6 × 3 m | 500 × 1,000 | 12 × 3 | 36 | 0 × 0 mm |
| 6 × 3 m | 960 × 960 | 6 × 3 | 18 | 240 × 120 mm |

The 609.6 mm square is a hypothetical two-foot tile that illustrates an exact fit. Check availability and the actual mechanical drawing separately. The first layout fills 14.5 × 4 m. If centered, it leaves 65.2 mm at each side and 133.6 mm at the top and bottom. Its active rectangle has a 29:8 aspect ratio versus the nominal face's 24:7. Export artwork against the final pixel map.

#### Save as `calculator.mts`

```typescript
// Physical lengths are integer micrometres. Electronic loads are integer pixels.
const ceilDiv = (n: bigint, d: bigint) => (n + d - 1n) / d

export function tile(
  widthUm: bigint, heightUm: bigint, cabinetWidthUm: bigint, cabinetHeightUm: bigint
) {
  if ([widthUm, heightUm, cabinetWidthUm, cabinetHeightUm].some(n => n <= 0n))
    throw new RangeError("Opening and cabinet dimensions must be positive")

  const columns = widthUm / cabinetWidthUm
  const rows = heightUm / cabinetHeightUm
  const gapWidthUm = widthUm % cabinetWidthUm
  const gapHeightUm = heightUm % cabinetHeightUm
  return {
    columns, rows, count: columns * rows, gapWidthUm, gapHeightUm,
    exact: gapWidthUm === 0n && gapHeightUm === 0n
  }
}

export function portPlan(
  count: bigint, pixelsWide: bigint, pixelsHigh: bigint,
  portBudgetPx: bigint, primaryOutputs: bigint, deviceBudgetPx: bigint
) {
  const inputs = [count, pixelsWide, pixelsHigh, portBudgetPx, primaryOutputs, deviceBudgetPx]
  if (inputs.some(n => n <= 0n))
    throw new RangeError("Counts, pixel dimensions and budgets must be positive")

  const cabinetPx = pixelsWide * pixelsHigh
  const perPort = portBudgetPx / cabinetPx
  if (perPort === 0n) throw new RangeError("One intact cabinet exceeds the port budget")

  const totalPx = count * cabinetPx
  const primaryPorts = ceilDiv(count, perPort)
  return {
    totalPx, perPort, primaryPorts,
    pixelOnlyMinimum: ceilDiv(totalPx, portBudgetPx),
    enoughOutputs: primaryPorts <= primaryOutputs,
    withinDeviceBudget: totalPx <= deviceBudgetPx
  }
}
```

#### Save as `check.mts` beside the calculator

```typescript
import assert from "node:assert/strict"
import { tile, portPlan } from "./calculator.mts"

const ft = 304_800n
const mm = 1_000n
const bulletin = tile(48n * ft, 14n * ft, 500n * mm, 500n * mm)
assert.deepEqual(bulletin, {
  columns: 29n, rows: 8n, count: 232n,
  gapWidthUm: 130_400n, gapHeightUm: 267_200n, exact: false
})
assert.equal(tile(48n * ft, 14n * ft, 2n * ft, 2n * ft).count, 168n)
const metric = tile(6000n * mm, 3000n * mm, 500n * mm, 500n * mm)
assert.equal(metric.exact, true)
assert.equal(metric.count, 72n)

const profiles = [
  [659_722n, 20n, 5n, 13n],
  [2_592_000n, 6n, 20n, 4n],
  [2_951_200n, 6n, 22n, 3n]
] as const
for (const [budget, outputs, perPort, ports] of profiles) {
  const p = portPlan(64n, 480n, 270n, budget, outputs, 9_000_000n)
  assert.equal(p.totalPx, 8_294_400n)
  assert.equal(p.perPort, perPort)
  assert.equal(p.primaryPorts, ports)
  assert.ok(p.enoughOutputs && p.withinDeviceBudget)
}

const extraRow = portPlan(72n, 480n, 270n, 659_722n, 20n, 9_000_000n)
assert.ok(extraRow.enoughOutputs && !extraRow.withinDeviceBudget)
const split = portPlan(10n, 512n, 384n, 659_722n, 3n, 9_000_000n)
assert.equal(split.pixelOnlyMinimum, 3n)
assert.equal(split.perPort, 3n)
assert.equal(split.primaryPorts, 4n)
assert.equal(split.enoughOutputs, false)
assert.equal(portPlan(10n, 512n, 384n, 2_592_000n, 6n, 9_000_000n).perPort, 13n)
assert.equal(portPlan(10n, 512n, 384n, 2_951_200n, 6n, 9_000_000n).perPort, 15n)
assert.throws(() => tile(1n, 1n, 0n, 1n), RangeError)
assert.throws(() => portPlan(1n, 480n, 270n, 100_000n, 1n, 9_000_000n), RangeError)
console.log("Cabinet and port checks passed")
```

Run `node check.mts`. A successful run prints `Cabinet and port checks passed`.

#### Why the order of rounding matters

With identical cabinets, round **down** to whole cabinets per port, then **up** to whole ports. For a separate UHD example, eight columns by eight rows of 480 × 270 pixel cabinets give 3,840 × 2,160 pixels. This example uses the native pixel map independently of the billboard layouts above.

| Published profile at 8-bit, 60 Hz | Pixels per port | Intact cabinets per port | Minimum primary ports |
|---|---:|---:|---:|
| [MX40 Pro v1.5.0](https://oss.novastar.tech/uploads/2025/09/MX40-Pro-LED-Display-Controller-User-Manual-V1.5.0.pdf#page=9) with A10s Pro | 659,722 | 5 | 13 |
| [COEX xR v1.0.1](https://oss.novastar.tech/uploads/2023/07/COEX-Solution-xR-Virtual-Shooting-Instruction-Manual-V1.0.1.pdf#page=24) with CX40 Pro and CA50E | 2,592,000 | 20 | 4 |
| [CX40 Pro v1.5.0](https://oss.novastar.tech/uploads/2025/09/CX40-Pro-LED-Display-Controller-User-Manual-V1.5.0.pdf#page=33) with CA50E or XA50 Pro | 2,951,200 | 22 | 3 |

Try ten 512 × 384 pixel cabinets on 1G. The total is 1,966,080 pixels. Dividing by 659,722 suggests three ports. Only three whole cabinets fit on each port, so three ports leave one cabinet unassigned. **Four ports** are the minimum. For the same cabinet the xR and CX40 Pro 5G limits above fit 13 and 15 whole cabinets per port, respectively.

Check the native matrix and receiving card against the signed project bill of materials. Enter the outputs left after redundancy and the device limit for the actual configuration. A zero grid count means the opening cannot take a whole cabinet. Even when both capacity checks pass, verify the permissible load width, wiring path, frame rate, bit depth, receiving cards and firmware in the controller project.

Chipshow publishes the [dimension and cabinet-fit guide](https://www.chipshow.com/standard-billboard-dimensions-guide/) behind these examples.

---

## 3 · LinkedIn engineering article

### US Outdoor LED Display Permitting Checklist

**UL 48, FCC Part 15, NEC 600 & 120/208/240/277V 60Hz Power**

*By Chipshow*

The service drawing says 480Y/277 V. The sign schedule says “outdoor LED.” The selected power supply data sheet stops at 240 V AC.

Would you release that sign for fabrication?

I'd return the schedule with one question. **What voltage will actually reach the input terminals of the approved sign assembly?** A 277 V circuit is outside that example supply's rating. The designer needs to resolve the mismatch and document the final configuration before procurement.

Here is a permit review that gives each question an owner.

#### 1. Ask the permit lead which approvals apply to the address

Start with the authority having jurisdiction (AHJ). Record the local sign ordinance, adopted electrical code edition, amendments and required sign, structural and electrical permits. Ask about allowable area, setbacks, operating hours, brightness limits and automatic dimming. Put the dimensioned elevation, mounting details and any required structural calculations in the same submission.

For a concrete example, [New York City's sign permit guidance](https://www.nyc.gov/site/buildings/safety/sign-permit-reqs.page) describes separate electrical work permits for signs requiring an electrical connection. The permit lead should document the process for the actual site.

#### 2. Ask the sign shop what the listing covers

For a project specifying UL 48, request a proposed label, the certification file or directory record and the drawing that identifies the finished sign. Match the manufacturer, assembly, outdoor suitability, electrical ratings and any field assembly conditions. For a retrofit, identify the existing enclosure and the permitted changes.

A [recognized power supply](https://www.ul.com/thecodeauthority/knowledge/ul-component-recognition-classification) provides evidence about that component. The reviewer still needs evidence covering the completed sign. [UL Solutions explains electric sign and component certification](https://www.ul.com/services/solutions-electric-sign-and-sign-component-manufacturers). Raise gaps with the AHJ and the certification body before substituting parts.

#### 3. Ask the supplier how the electronics meet FCC Part 15

Request the equipment identifier, applicable class, authorization route and supporting test configuration. Check which controller, power supplies, cables and enclosure the report covers. Determine the intended environment using the [Class A and B definitions](https://www.law.cornell.edu/cfr/text/47/15.3).

For covered digital devices, [47 CFR §15.101](https://www.law.cornell.edu/cfr/text/47/15.101) identifies the permitted authorization procedures. Where the supplier uses a Supplier's Declaration of Conformity, ask for the [compliance information and US responsible party](https://www.law.cornell.edu/cfr/text/47/2.1077). If the sign includes a radio, review [the transmitter authorization](https://www.law.cornell.edu/cfr/text/47/15.201) and integration conditions separately.

#### 4. Ask the electrical designer to put the load voltage on the one-line diagram

These are common nominal US supply arrangements at 60 Hz, as shown in the [USDA voltage tables](https://www.rd.usda.gov/media/file/download/uep-bulletin-1724d-114.pdf#page=4).

- **120/240 V split phase** provides nominal 120 V from line to neutral and 240 V between lines.
- **208Y/120 V three-phase wye** provides 120 V from line to neutral and 208 V between lines.
- **480Y/277 V three-phase wye** provides 277 V from line to neutral and 480 V between lines.

For each sign input, show the scheduled voltage, frequency, maximum input current and matching equipment rating. Ask the designer to check supply variation, startup current, simultaneous loads and protection. Keep typical video energy estimates in the operating-cost worksheet.

#### 5. Walk the disconnect and bonding details on paper

Under the locally adopted NEC Article 600, ask the electrical contractor to identify every supply, the sign disconnect, its location and access, and how the sign and any separately fed controller are isolated. Show branch-circuit protection, grounding and bonding, weather exposure and service access. The [IAEI review of Article 600](https://iaeimagazine.org/electrical-fundamentals/when-is-a-sign-not-just-a-sign-2/) gives useful inspection questions. The adopted edition and AHJ govern the project.

**The handoff I would use** is a single revision-controlled row for each sign. Give it a drawing number, approved assembly, listing evidence, FCC record, actual input voltage, disconnect location and unresolved items. If a late power-supply swap changes that row, return it to the electrical designer and listing holder for review.

The [Chipshow US outdoor sign permit guide](https://www.chipshowledusa.com/led-engineering/us-outdoor-led-ul48-fcc-electrical-permitting-guide/) expands this checklist for the submittal meeting.

---

## 4 · Reddit field guide

*Posting note, outside the post. Choose r/CommercialAV or r/VIDEOENGINEERING. Check the current community rules on manufacturer contributions, AI-assisted text and links. Post once. Omit the final source line where affiliation links are restricted. If links are prohibited, keep the component names in plain text. If the contribution itself is disallowed, hold it.*

### Single Dead Pixel vs 16-Pixel IC Cluster vs Post-Swap Color Seam — 5-Minute LED Wall Triage

I'm posting on behalf of Chipshow, an LED display manufacturer. Here's a way to get a useful fault report in five minutes, before anyone resets the wall or changes a calibration file.

The first thing I'd write down is **what the fault lines up with**. One pixel, a repeating interval and the edge of a replacement module send you in three different directions.

**0:00–1:00 | Save the starting point.** Get a wide shot and a close shot of the same frame. Pick a coordinate origin, say the top left as viewed from the audience. Note the cabinet, module and last change. If you're live, wait for an approved test window. Keep everything at the normal operating brightness.

**1:00–2:00 | Separate a pixel from a color channel.** With permission, show steady black, red, green, blue, white and neutral gray. A point that stays dark on red but follows green and blue gives you a red-channel symptom. A point dark on all three primaries gives you a different symptom. A bright point on black is worth its own photo. Check by eye as well as on camera. Lock exposure and white balance between shots.

**2:00–3:00 | Count the spacing.** Sixteen adjacent dark pixels and one dark pixel every sixteen positions are different patterns. For example, x = 7, 23, 39 and 55 on the same row means a 16-pixel interval with four affected positions. Write down whether it repeats on another row or across a module boundary.

Some driver ICs have sixteen outputs, as the [TI TLC5928 product page](https://www.ti.com/product/TLC5928) illustrates. The scan design, color routing and PCB layout determine which LEDs share circuitry. The interval alone can't identify a failed chip. Compare it with the actual module map before choosing a replacement.

**3:00–4:00 | Trace the seam.** If a rectangle appeared after a swap, put up low and mid gray. Does the boundary match the new module, the entire cabinet or everything on one receiving card? For a module-shaped patch, compare part revisions and LED bin records. Was the spare part of the matched batch? Check whether module-specific calibration coefficients are available and enabled. [NovaStar’s module flash example](https://www.novastar.tech/tpl/ARMOR_SERIES.html) shows why the receiving card and module revision matter. For a larger block, start with the receiving-card map and configuration history.

**4:00–5:00 | Rule out a source artifact.** If the operator has a documented internal test pattern, compare it with the same flat color through the normal input. A defect that disappears on the internal pattern moves the upstream path up the list. Record where the pattern entered the chain. Save the working configuration before any changes.

That ends the visual check. Leave cabinet access and hardware swaps to authorized service staff under the site's isolation procedure. Avoid broadcasting a new receiver file or copying the neighboring module's calibration.

A useful handoff could read, “Green field, row 12, x = 7/23/39/55, same positions on internal green, first seen after the module change.” Keep project identifiers and serial numbers off the public thread.

Has anyone seen a repeating interval that stopped exactly at the receiver boundary? Which comparison narrowed it down?

[Chipshow's fault map and documentation checklist](https://www.chipshow.com/led-engineering/led-module-dead-pixel-claim-map/) is the source for the field notes.

---

## 5 · Medium or ProAV trade press

### EU Commercial DOOH vs Highway VMS — Why EN 12966 Does Not Apply to Retail Billboards

**A buyer's guide to CE marking, EN 55032, IEC 60364, the 30 mA RCD question and separate UK requirements**

*By Chipshow*

Two screens can face the same road. One advertises a supermarket's weekend offer. The other tells drivers that a lane is closed. Before asking either supplier for a certificate, ask the project owner to write one sentence describing who controls the messages and what those messages do.

That sentence can change the tender.

#### Start with the job the sign performs

A retail digital out-of-home (DOOH) billboard has an advertising function. **EN 12966 does not apply to an advertising-only retail billboard simply because passing drivers can see it.** The [standard's product scope](https://knowledge.bsigroup.com/products/road-vertical-signs-variable-message-traffic-signs-1) concerns variable message traffic signs. A road authority procuring a highway variable message sign (VMS) can specify the applicable edition, performance classes and supporting evidence for that traffic function.

If the screen must also carry traffic instructions, identify the authority, message priority, control arrangements and acceptance criteria before settling the scope. Local planning, road-safety, luminance and operating-hour restrictions can still apply to a retail installation.

A useful clarification to send back to the buyer is, “Will this sign display advertising only, or must it also deliver traffic-control messages on behalf of a road authority? Please identify the required performance classes if the latter applies.”

#### Match the declaration to the supplied equipment

For a display placed on the EU market as apparatus, start with the equipment identifier and the manufacturer's signed EU Declaration of Conformity. Match the declared product to the quotation, cabinet revision, power supply and controller configuration. If a supplier changes the power supply after testing, ask how the technical documentation covers the revised assembly.

The manufacturer takes responsibility under the [EU CE marking framework](https://europa.eu/youreurope/business/product-rules-compliance/general-product-compliance/ce-marking/index_en.htm). Ask which legislation applies, including the [EMC Directive](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32014L0030) and, where the equipment falls within its scope, the [Low Voltage Directive](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32014L0035). If the supplier relies on a fixed-installation provision, ask for its specific basis and the installation documentation. Bolting a catalog display to a wall does not, by itself, settle the classification.

#### Read the emissions report alongside the site plan

Where EN 55032 is used for multimedia equipment, check the emissions class, report edition, representative configuration and any installation restrictions. Ask the supplier to explain the intended environment, especially where shops share a building with homes. A retail address alone cannot resolve the Class A or Class B question.

Ask separately for immunity evidence, such as EN 55035 where applicable. The [EU list distinguishes emissions and immunity](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A02019D1326-20220610). Check the [European Commission's current references](https://single-market-economy.ec.europa.eu/single-market/goods/european-standards/harmonised-standards/electromagnetic-compatibility-emc_en) for the editions and dates relevant to the project.

#### Give the site designer a leakage budget

A typical 230/400 V, 50 Hz three-phase supply has nominal [230 V line to neutral and 400 V between lines](https://www.electrical-installation.org/enwiki/Definition_of_voltage_ranges). Ask the designer to record the actual circuit voltage and match it to the equipment rating. The national installation rules implementing the relevant IEC 60364 provisions govern the site design.

A residual current device (RCD) rated at 30 mA for additional protection is a familiar requirement for specified applications, including certain general-use socket outlets and outdoor mobile equipment. [Those circuit conditions matter](https://www.electrical-installation.org/enwiki/Additional_protection%3A_High_sensitivity_RCDs). A permanently connected display feeder needs its own assessment of the earthing arrangement, protection requirements, equipment characteristics and national rules.

Consider a tender specifying a 30 mA RCD. Suppose sixteen supplies on one circuit each contribute a declared 0.6 mA of normal leakage under the same conditions. A conservative arithmetic sum gives **16 × 0.6 = 9.6 mA** before the controller, cables or other equipment.

If the applicable design uses the [IEC 60364-5-53 unwanted-tripping criterion](https://cdn.standards.iteh.ai/samples/23558/d63598af90cf412a9fc620ef55d4219c/IEC-60364-5-53-2019-AMD1-2020.pdf#page=7) of less than 0.3 times rated residual operating current, the comparison value is **0.3 × 30 = 9 mA**. The example exceeds it by 0.6 mA. This screens for unwanted tripping. It does not predict an actual trip at 9 mA.

Have the electrical designer review circuit grouping, leakage waveforms, compatible device types and coordination against the [applicable edition](https://webstore.iec.ch/en/publication/104394). Keep required protection in place. Ask for recorded [installation verification](https://webstore.iec.ch/en/publication/24656) at handover.

#### Keep the UK on a separate schedule

For **Great Britain**, check the [GB product rules](https://www.gov.uk/guidance/placing-ukca-or-ce-marked-products-on-the-market-in-great-britain) for the applicable CE or UKCA route. For **Northern Ireland**, check [CE and the circumstances requiring UKNI alongside it](https://www.gov.uk/guidance/placing-ce-or-ce-and-ukni-marked-products-on-the-market-in-northern-ireland). Record the relevant importer, conformity route and local installation requirements for each destination.

For the tender, use one register with four columns. List the intended use, exact equipment revision, supporting document and owner of any open issue. Give planning consent and electrical verification their own rows.

The [Chipshow EU commercial DOOH guide](https://chipshow.eu/led-engineering/eu-commercial-dooh-ce-en55032-iec60364-guide/) includes the procurement checklist for the display and its installation.
