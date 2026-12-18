# Vostivo Multisport Product Contract

- **Status**: **APPROVED by the product owner, 2026-12-11. Binding product source of truth.**
- **Scope**: product identity and architecture boundaries for every sport
  vertical. Implementation status is tracked separately in
  [`MULTISPORT-GAP-MATRIX.md`](./MULTISPORT-GAP-MATRIX.md). This contract does
  not claim that anything is implemented.
- **Source — RECONCILED 2026-12-14**: the owner's original
  `VOSTIVO_MULTISPORT_PRODUCT_CONTRACT_V1.md` (dated 2026-12-11, SHA-256
  `5af1621726e9309a2aacea4f4ef8661b48d584e9ed05f6bf4e1647a432aa0855`) is
  embedded verbatim in **Annex A**. MS-1..MS-13 were restated from the owner's
  messages before V1 was available; MS-14..MS-19 carry the rules that exist
  only in V1. The section-by-section mapping is in **V1 reconciliation**
  below. Two conflicts between approved sources (CONFLICT-1, CONFLICT-2) were
  resolved by the owner: CONFLICT-1 on 2026-12-15, CONFLICT-2 on 2026-12-17. Keep this
  single file; Annex A is the only copy of V1 in the repository.

- **Related**: ADR-0011 (Functional Fitness on a shared Vostivo Core). It is
  PARTIALLY ACCEPTED (2026-12-17): the Shared Core boundaries D1–D6 and D12
  are accepted; the Functional Fitness details remain PROPOSED. Its text is not yet published in this repository; until it is, the accepted boundaries are summarized in ADR-0012 and in `VOSTIVO_V2_M0_DECISION_SUMMARY.md` §10.

## Definition

> **ONE BRAND. MULTIPLE DISCIPLINES. ONE ATHLETE IDENTITY. SPORT-SPECIFIC
> TRAINING AND PROGRESS.**

Vostivo is **one multisport training platform**. It is not a Strength app
with other sports bolted on.

## Binding principles

| #     | Principle                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MS-1  | At onboarding the athlete chooses a **primary sport**. They may add **additional sports**.                                                                                                                                                                                                                                                                                                                                             |
| MS-2  | The athlete switches between sports **within one account**. A sport never requires a second account, identity or login.                                                                                                                                                                                                                                                                                                                |
| MS-3  | **Today, Plan, Active Workout, History and Progress adapt to the selected sport**: they show that sport's training, metrics and language.                                                                                                                                                                                                                                                                                              |
| MS-4  | **Strength**, **Functional Fitness/CrossFit**, **Running** and **Combat** each have their own sport-specific training logic and performance metrics.                                                                                                                                                                                                                                                                                   |
| MS-5  | A **Shared Vostivo Core** owns everything that is not sport-specific: identity and auth, permissions, the athlete profile and sport membership, training schedule and session lifecycle, shared session/plan/block concepts, history and evidence envelopes, offline persistence, sync, outbox and idempotency, **adherence**, **notification plumbing**, Athlete Memory infrastructure, coach assignment and the audit trail (V1 §2). |
| MS-6  | **Strength sets are not a universal data model.** Other sports never store their results as `performed_sets`, as fake loads or reps, or by reinterpreting Strength fields. **Results from one sport never feed another sport's engine.** For example, CrossFit results never influence Strength progression.                                                                                                                           |
| MS-7  | **Rollout order**: Strength is the first product vertical, the only one implemented today. Functional Fitness is in development, at design stage. Running and Combat are future sports.                                                                                                                                                                                                                                                |
| MS-8  | Onboarding separates **training experience** (`BEGINNER / INTERMEDIATE / ADVANCED`, per sport) from **product mode** (`GUIDED / ADAPTIVE / EXPERT`, how much Vostivo decides versus the athlete). They are never one field.                                                                                                                                                                                                            |
| MS-9  | **Designed ≠ implemented ≠ tested ≠ verified on a physical phone.** Every report uses the V1 §5.4 vocabulary `DESIGNED / IMPLEMENTED / TESTED (PC) / TESTED (HW) / BLOCKED / FUTURE` (CONFLICT-2, approved 2026-12-17). A document, a merged PR, a PC test and a device PASS are never reported as each other.                                                                                                                         |
| MS-10 | **Training experience is per sport; product mode is one per athlete** and independent of experience (refines MS-8).                                                                                                                                                                                                                                                                                                                    |
| MS-11 | **Coached is a coach–athlete relationship.** It is never a training-experience level and never a stored product mode; the UI may show a **derived** "Coached" state while an active `CoachingRelationship` exists. This matches the existing locked rule that persisted `experienceMode` excludes `COACHED`. V1 §1.5 lists Coached among product modes: **CONFLICT-1, resolved 2026-12-15 as below.**                                  |
| MS-12 | **No automatic cross-sport transfer** into any sport's progression or decisions without explicitly approved, versioned, explainable rules. Until such rules exist, other sports may only be _shown_ (calendar, informational warnings).                                                                                                                                                                                                |
| MS-13 | **Warm-up, main part and optional cooldown are part of the workout lifecycle from the start**, as Core session phases. They are not later add-ons or repurposed fields. Sport-specific content (such as Strength warm-up sets) belongs to the vertical.                                                                                                                                                                                |
| MS-14 | **Nothing unfinished is presented as finished.** No future discipline, proposal, seed, QA fixture, API endpoint or PC test is presented on the web, in the app or in a report as a feature athletes can use (V1 §0, §5.3).                                                                                                                                                                                                             |
| MS-15 | **No universal fitness score** (for example "fitness 87/100"). A combined activity overview may be added, but it never replaces per-sport progress (V1 §1.3, §1.4).                                                                                                                                                                                                                                                                    |
| MS-16 | **A generated plan is real or it is labelled.** A hand-authored QA fixture is never presented as an intelligently generated program. A sport generator explains why it recommended the plan and documents its methodology: experience, objective, equipment, volume, warm-up, rest, intensity, progression (V1 §1.6, §5.6).                                                                                                            |
| MS-17 | **One Coach Web, sport-specific coaching.** One coach surface and client context; planning and evaluation stay sport-specific; a coach sees history across the sports their permissions allow (V1 §1.7).                                                                                                                                                                                                                               |
| MS-18 | **Switching sport is side-effect free.** It never changes history, never replays another domain's outbox and never creates duplicate sessions or progress entries. Every session has exactly one athlete, sport/domain, workout type and ownership link (V1 §2).                                                                                                                                                                       |
| MS-19 | **Sport selection and per-sport experience are binding V2 scope.** The athlete consciously chooses a discipline and sets Beginner / Intermediate / Advanced for it; this is not deferred "until later" because Strength ships first. The release scope of the selector is specified explicitly (current roadmap: M2) (V1 §5.5, §3).                                                                                                    |

## Consequences for every change

1. **Placement**. Every new concept is classified as one of:
   - **Shared Core**: sport-agnostic, so every sport can use it unchanged.
   - **Sport vertical**: Strength, Functional Fitness, Running or Combat.

   Sport-specific logic placed in a Core module, or a Core concept named after
   one sport, is a contract violation.

2. **Engines are per sport.** These are Strength engines:
   - progression;
   - available-time adaptation;
   - equipment adaptation;
   - missed-workout adaptation, as long as it reasons about exercises and sets;
   - any program generator.

   Their names, inputs and outputs say so, for example
   `strength-program-generation`. A future sport gets its own engine, never a
   branch inside a Strength engine.

3. **Sport identity is explicit in data.**
   - Every plan, planned workout, execution session and result has exactly one
     owning sport/domain. ADR-0011 D2 proposes `owningDomain` for this.
   - Nothing infers a sport from data shape.
   - Existing rows are Strength by backward-compatible default.
4. **Per-sport surfaces.**
   - Today, Plan, Active Workout, History and Progress route by sport.
   - Shared chrome (navigation, profile, sync status) stays common.
   - A sport-specific widget never appears for another sport.
5. **Onboarding has two layers.**
   - Shared: account, primary sport, additional sports, product mode,
     availability, constraints.
   - Per sport: experience, goals, sport-specific baselines and equipment.
6. **Backward compatibility.** The existing Strength behaviour, data and sync
   commands keep working unchanged while the Core is generalized. Migrations
   are additive. This follows ADR-0011 D6 and D12.
7. **Reporting.** Every status report on a feature names its state:
   `DESIGNED` / `IMPLEMENTED` / `TESTED (PC)` / `TESTED (HW)` / `BLOCKED` /
   `FUTURE`. Older documents that say `DEVICE-VERIFIED` mean `TESTED (HW)`.
   This follows MS-9 and V1 §5.4.
8. **Every brief states Core vs sport module** and checks the impact on the
   other sports, ownership, schema and Progress before design (V1 §5.1–§5.2).
9. **Pre-PR check (V1 §6):** "Will this change still let one athlete use
   several disciplines, each with its own real progress, without
   contaminating history and without duplicates?" If not, the change is
   outside the contract.

## Current V1 release scope vs brand

- **Brand and architecture**: multisport. This contract governs both.
- **Shippable today**: Strength/Hypertrophy only.
- **Strength-only wording**: existing documents that describe _the
  implemented Strength vertical_ in Strength-only terms are correct for that
  vertical. They are wrong only where they define **Vostivo as a whole** as
  Strength-only. See the gap matrix for the review list.

## Change control

Changing this contract requires explicit product-owner approval and an update
of this file in the same change.

Implementation sessions that hit a conflict with this contract follow
`CLAUDE.md` → **Mandatory principle**: STOP, REPORT, PROPOSE.

## V1 reconciliation (2026-12-14)

| V1 section                                                                                                                    | Where it lives now                                           | Result                                     |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------ |
| §0 North star, Strength first, FF next, Running/Combat future                                                                 | Definition, MS-7                                             | consistent                                 |
| §0 no future discipline presented as finished                                                                                 | **MS-14** (new)                                              | added                                      |
| §1.1 primary sport, more sports, add/switch without new account or data loss                                                  | MS-1, MS-2, MS-18                                            | consistent                                 |
| §1.2 active sport drives Today/Plan/Active Workout/Progress and recommendations                                               | MS-3; switcher placement stays a UX question (V1 §6)         | consistent                                 |
| §1.3 per-sport metrics; no "fitness 87/100"                                                                                   | MS-4, **MS-15** (new)                                        | added                                      |
| §1.4 one identity; overview never replaces per-sport progress; cross-sport context only with clear rules                      | MS-2, MS-6, MS-12, MS-15                                     | consistent (MS-12 is the stricter reading) |
| §1.5 experience vs product mode, **mode list includes Coached**                                                               | MS-8, MS-10, MS-11                                           | **CONFLICT-1** (below)                     |
| §1.5 onboarding asks goal, days/time, equipment, preferences, constraints; short and contextual                               | Consequence 5                                                | consistent                                 |
| §1.6 fixture ≠ generator; explain why; discipline-specific warm-up/cooldown                                                   | **MS-16** (new), MS-13                                       | added                                      |
| §1.7 one Coach Web, sport-specific coaching, permissioned cross-sport history                                                 | **MS-17** (new), MS-5                                        | added                                      |
| §2 Core ownership list (incl. adherence, notification plumbing)                                                               | MS-5 (extended)                                              | extended                                   |
| §2 sport-domain ownership (prescription, execution, engine, scoring, evidence, progression, comparability, scaling, Progress) | MS-4, MS-6, Consequence 2                                    | consistent                                 |
| §2 integrity invariants (one domain per session, no foreign replay, no duplicates, additive new sports)                       | MS-6, **MS-18** (new), Consequences 3 and 6, ADR-0012        | added                                      |
| §3 flow: sport → level and goal → context → plan preview → activation                                                         | MS-19, V2 model §4 M2/M5                                     | consistent                                 |
| §4 implementation status table (as of 2026-12-11)                                                                             | Annex A (snapshot); live state in `MULTISPORT-GAP-MATRIX.md` | kept as snapshot                           |
| §5.1–§5.3, §5.6, §5.8, §5.9 guardrails                                                                                        | Consequences 1, 8, MS-14, MS-16, Change control, `CLAUDE.md` | consistent                                 |
| §5.4 status vocabulary                                                                                                        | MS-9, Consequence 7                                          | **CONFLICT-2** (below)                     |
| §5.5 sport selector not "later"                                                                                               | **MS-19** (new)                                              | added                                      |
| §5.7 priority order (audit → sport IDs, routing, per-sport history → onboarding → generation; small safe changes)             | V2 model roadmap M1 → M2 → M5                                | consistent                                 |
| §6 open items                                                                                                                 | V2 model open decisions                                      | consistent                                 |

**CONFLICT-1 — Coached.** V1 §1.5 lists _Guided / Adaptive / Expert / Coached_
as product modes. MS-11 and the locked rule on `main` (`experienceMode`
excludes `COACHED`) say Coached is a relationship. **Proposed resolution
(owner's brief, 2026-12-14; APPROVED 2026-12-15):** Coached is a separate
`CoachingRelationship`, never a fourth `ProductControlMode` value; the UI may
show a derived "Coached" state. This keeps V1's intent (the athlete sees that
they are coached) and the locked data rule.

**CONFLICT-2 — status vocabulary.** V1 §5.4 uses six states; MS-9 used three.
**Proposed resolution (owner's brief, 2026-12-14; APPROVED 2026-12-17):** the V1
vocabulary everywhere; `DEVICE-VERIFIED` in older documents reads as
`TESTED (HW)`.

## Annex A — original contract V1 (verbatim)

SHA-256 of the original file:
`5af1621726e9309a2aacea4f4ef8661b48d584e9ed05f6bf4e1647a432aa0855`. The text
between the fences below is byte-identical to the file.

```text
# VOSTIVO — Multisport Product Contract V1

**Status:** ZÁVAZNÉ produktové principy / produktový source of truth pro další zadání. **Není to důkaz implementace.**
**Datum konsolidace:** 11. 12. 2026
**Rozsah:** Athlete app, společné Core, sportovní domény, onboarding, Plan/Today/Progress, datová integrita, Coach.
**Vlastník produktu:** Vostivo; implementaci a stav musí potvrdit repository audit.

## 0. North star — nezměnit bez explicitního produktového rozhodnutí

> **ONE BRAND. MULTIPLE DISCIPLINES. ONE ATHLETE IDENTITY. SPORT-SPECIFIC TRAINING AND PROGRESS.**

Vostivo **není pouze Strength/Hypertrophy workout logger**. Je to **jedna multisportovní tréninková platforma**. Člověk si při úvodním nastavení vybere **sport / disciplínu**, případně více sportů, a v aplikaci si jednoduše přepíná, **který sport nyní používá**. Pro zvolený sport vidí příslušný plán, dnešní úkol, tréninkovou obrazovku, historii, statistiky a doporučení pro progres.

Strength je **první produktová vertikála**, nikoli trvalé omezení aplikace. Functional Fitness / CrossFit je další vyvíjená doména. Running a Combat jsou budoucí disciplíny. Žádná budoucí disciplína se nesmí na webu nebo v aplikaci vydávat za hotovou, dokud není funkčně implementována.

## 1. Pravidla uživatelského zážitku (schválené principy)

1. **Sport selection:** Při onboardingu uživatel vybere svůj primární sport (např. Strength / Hypertrophy nebo Functional Fitness). Architektura podporuje také více současně aktivních disciplín a sekundární sporty. Sport se později dá přidat nebo přepnout bez nového účtu a bez ztráty původních dat.
2. **Sport context:** Aktivní vybraný sport určuje obsah **Today, Plan, Active Workout, Progress** a příslušná doporučení. Změna sportu je jasná a snadno dostupná, aniž by vznikly čtyři samostatné aplikace. Přesná poloha přepínače v UI je návrhová/UX otázka.
3. **Per-sport progress:** Každý sport má vlastní podloženou historii výkonů, metriky a pravidla progrese. Strength: cviky, série, opakování, zátěže, objem, progresivní přetížení. Functional Fitness: workout formát, score/time/rounds/reps, standard, scaling, benchmark comparability, kapacita a výkon podle modality. Running: distance, duration, pace, relevantní intenzitní/tréninkové metriky. Combat: doménové metriky teprve definovat. Žádné bezobsažné společné skóre typu „fitness 87/100“.
4. **Shared identity:** Jeden athlete account, jedna identita a společný kontext napříč sporty. Společný pohled na celkovou aktivitu lze doplnit, ale **nenahrazuje detailní progres jednotlivých disciplín**. Cross-sport data lze použít jako kontext pro zátěž/obnovu pouze s jasnými pravidly; výsledky se nesmí míchat do nesouvisející progrese.
5. **Onboarding:** Oddělit **tréninkovou zkušenost** (Beginner / Intermediate / Advanced) od **režimu produktu** (Guided / Adaptive / Expert / Coached). Jsou to dvě rozdílné osy. Zvolený sport může mít vlastní zkušenostní kontext; nemá se zaměňovat za úroveň používání aplikace. Onboarding dále zjišťuje cíl, tréninkové dny/čas, vybavení, preference a omezení relevantní ke sportu; má být stručný a kontextový.
6. **Meaningful training:** První plán není ručně vložená QA fixture vydávaná za inteligentně vytvořený program. Sport-specific generator/prescription musí umět vysvětlit, proč byl plán doporučen. Warm-up, working sets/session components a případný cooldown musí odpovídat konkrétní disciplíně, ne univerzálnímu Strength schématu.
7. **Coach:** Jeden Coach Web a klientský kontext, přesto sportovně specifické plánování a hodnocení. Trenér může vidět tréninkovou historii napříč dostupnými sporty s respektováním oprávnění.

## 2. Architektonické hranice (schválené principy)

**Shared Vostivo Core** vlastní: athlete identity, autentizaci/permissions, sport membership, training schedule/lifecycle, společné koncepty session/plan/block, history/evidence envelopes, offline persistence/sync a idempotenci, adherence, notification plumbing, Athlete Memory infrastructure, coach assignment a audit trail.

**Sport-specific domény** vlastní: prescription schema, session execution, sportovní engine a validace, scoring, performance evidence, progression policy, benchmark/PR comparability, škálování/scaling a sport-specific Progress read models/UI.

**Integritní invarianty:**

- Každá session má jednoznačného sportovce, doménu/sport, typ workoutu a jednoznačnou vlastnickou/identifikační vazbu.
- Strength sets nejsou schéma pro ukládání Functional Fitness workoutů; FF výsledky nesmějí ovlivnit silovou progresi. Totéž platí pro Running a další domény.
- Sdílené Core smí poskytovat společné životní cykly a události, ale **nepředstírá univerzální scoring a jedno univerzální prescription schema**.
- Přepnutí sportu nemění historii, neprovádí replay outboxu cizí domény a nesmí vytvořit duplicity session ani progress entries.
- Offline/local-first persistence, bezpečný sync, idempotence, data ownership a audit se chrání pro všechny sporty.
- Existující Strength data a engine se zachovají; další sport se přidává jako separátní doména nad společným Core, nikoli nebezpečným přepisem Strength.

## 3. Koncepční průchod aplikací

**Úvod:** vyber disciplínu / primární sport -> pro daný sport vyber Beginner / Intermediate / Advanced a cíl -> zadej kontext -> zobraz sport-specific plan preview -> potvrď aktivaci (account gate podle produktové specifikace).

**Běžný den:** vybraný sport (viditelný aktivní kontext) -> Today pro daný sport -> sportovní Workout/Session -> sport-specific History a Progress -> případně změna sportu -> jiné sportovní Today/Plan/Progress, bez přihlášení do druhého účtu.

**Více sportů najednou:** jeden účet; uživatel může plánovat a logovat více domén. Zvolení primárního sportu nemá mazat nebo blokovat sekundární. Cross-sport plánování a agregace zátěže musí být explicitně specifikované před implementací, aby neexistovaly skryté úpravy plánů.

## 4. Produktová fakta vs. implementace — stav podle auditů 11. 12. 2026

| Oblast | Produktový požadavek | Aktuální známý stav |
|---|---|---|
| Strength logger, persistence, sync | funguje v rámci domény | Ověřeno na Android QA pro Strength; ostatní sportovní domény neprokázány touto sadou testů |
| Strength progression/available-time/equipment/missed | sport-specific adaptace | Existující implementace nad hotovým programem dle CC auditu |
| Strength generator | personalizovaný skutečný program | **NOT IMPLEMENTED** dle CC auditu; fixture není generator |
| Sport selection + multi-sport switching | primární sport + možnost dalších sportů | **NEOVĚŘENO / není doložena hotová Athlete UX implementace** |
| Sport-specific Progress a history | vlastní důkazy a metriky pro každý sport | **Požadavek; FF/Running aktuální plný implementační stav vyžaduje samostatný audit** |
| Training experience vs Guided/Adaptive/Expert | dvě odlišné dimenze | Onboarding Training Profile není implementovaný podle CC auditu |
| Functional Fitness / CrossFit | samostatná další sportovní doména | Návrhy/specifikace existují; neodvozovat hotovost z Blueprintu |
| Running | budoucí specializovaná doména | **Future**; bez neověřených release claims |
| Combat | budoucí specializovaná doména | **Future**; doménové metriky nutno navrhnout |
| Realistic Strength QA WALK04 | ruční technická fixture | Podle CC reportu implementováno lokálně, testy 17/17 na kopii DB; **není** produkční generátor a HW ověření stále chybí |

## 5. Guardrails pro Claude Code a projektové plánování

1. Každé nové produktové zadání musí uvádět, jestli mění **Core**, nebo konkrétní **sport-specific modul**.
2. Před designem/implementací nové funkcionality zkontrolovat dopad na ostatní sporty, ownership, schema a Progress.
3. Neoznačovat návrh, seed, testovací fixture, API endpoint ani PC test jako hotovou funkci pro sportovce.
4. V každém reportu používat **DESIGNED / IMPLEMENTED / TESTED (PC) / TESTED (HW) / BLOCKED / FUTURE**.
5. Nedovolit, aby sportovní selector zůstal „někdy později“ jen proto, že první releasovaná vertikála je Strength. Uživatel musí mít vědomou cestu ke zvolené disciplíně; způsob a release scope musí být výslovně specifikován.
6. Při novém programu rozlišit skutečný generator od authored fixture a popsat metodiku (experience, objective, equipment, volume, warm-up, rests, intensity, progression).
7. Priority: audit skutečného multi-sport Core a FF stavu -> contract sport IDs, context routing a per-sport history/Progress -> onboarding sport selection + experience -> sport-specific program/session generation. Přednost mají bezpečné malé související změny, ne big-bang rewrite.
8. Bez explicitního souhlasu nemazat existující sportovní data ani neprovádět destruktivní migrace, replays, změny identit, publikaci nebo deployment.
9. Dokument propojit z kořenového CLAUDE.md a příslušných architecture/product docs; v zadáních povinně odkázat. V případě konfliktu před implementací eskalovat místo tichého nahrazení principu.

## 6. Co je stále otevřené — návrhy, nikoli zamčené detaily

- Konkrétní vizuální umístění přepínače sportů (sport switcher/hub/selection overlay).
- Přesný obsah combined multi-sport overview, agregované zatížení a interakce více současných plánů.
- Detaily sport-specific onboardingů a per-sport zkušenostních parametrů.
- Přesný obsah/priority release pro Functional Fitness, Running a Combat, podle skutečně implementovaného stavu.
- Technické entity/API/schema pro multisport, dokud neproběhne READ-ONLY repo audit.

**Kontrolní otázka před každým PR:** „Umožní tato změna stále jednomu sportovci používat více disciplín, každou s vlastním skutečným progresem, bez kontaminace historie a bez duplicit?“ Pokud ne, návrh je mimo kontrakt.
```
