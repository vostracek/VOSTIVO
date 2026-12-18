# Vostivo V2: Rozhodovací souhrn M0 (k finálnímu review)

- **Stav k 2026-12-18:** **M0 PASS.** Vlastník 2026-12-17 rozhodl všechny zbývající body (4, 5, 9, 10, 12, 3b), přijal ADR-0012 (R1–R7 s upřesněními C1–C4) a autorizoval dokumentační Draft PR (bod 20). Bod 20 je splněn tím, že tato dokumentace existuje jako Draft PR proti `main` (veřejně bezpečná verze, viz §11). Merge do `main` je samostatné kritérium M1 GO. Záznam je v §10. Schválená pravidla nejsou implementace: M1 je stále neimplementovaný.
- **Předchozí stav k 2026-12-17:** M0 DECISIONS COMPLETE; PASS čekal na vytvoření dokumentačního PR.
- **Předchozí stav k 2026-12-15:** **M0 OWNER APPROVAL PARTIAL** (ne PASS). Vlastník 2026-12-15 schválil směr; záznam a stav každého bodu jsou v §8. Původní stav 2026-12-14: READY FOR OWNER REVIEW.
- **Originál V1** dodán vlastníkem, SHA-256 `5af16217…0855` ověřen a doslovně vložen jako Annex A kontraktu. Pravidla jen z V1 jsou nově MS-14..MS-19.
- **Konflikty:** CONFLICT-1 (Coached = vztah) schválen 2026-12-15, CONFLICT-2 (terminologie stavů) schválen 2026-12-17 (§10). Dřívější text: „mají navržené řešení a čekají na podpis vlastníka“. Všechna rozhodnutí jsou v jedné tabulce v `VOSTIVO_V2_PRODUCT_MODEL.md` §3 „Decisions for owner review“.
- **Podrobnosti:**
  - `VOSTIVO_V2_PRODUCT_MODEL.md`
  - `adr/0012-sport-discriminator-owning-domain.md`

## 1. APPROVED (rozhodl vlastník)

| Rozhodnutí                                                                                                                                                                                                     | Kde                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Multisportová platforma: jeden účet, více sportů, sport-specific trénink, plán, historie a progres; Shared Core bez sportovní logiky; žádná kontaminace mezi sporty                                            | kontrakt MS-1..MS-9 a MS-14..MS-19 (sloučeno s originálem V1) |
| Zkušenost se nastavuje pro každý sport zvlášť; ProductControlMode je jeden na sportovce; Coached = vztah; žádné automatické přenosy mezi sporty; zahřátí, hlavní část a cooldown jsou součást průběhu tréninku | MS-10..MS-13                                                  |
| Strategie V2 = varianta B (řízená přestavba, žádná nová aplikace)                                                                                                                                              | V2 model                                                      |
| Tréninková metodika VATE jako architektonický směr (verzovaný, deterministický, vysvětlitelný, oddělený pro každý sport)                                                                                       | interní metodické review (nepublikováno), _předběžně přijato_ |
| Na `main` už platí: `experienceMode` nesmí obsahovat COACHED; Coached se bude odvozovat z budoucího `CoachingRelationship`                                                                                     | `CLAUDE.md` Locked decisions                                  |

**Coached:** V1 §1.5 uvádí Coached mezi režimy produktu, MS-11 a zamčené pravidlo na `main` z něj dělají vztah. Navržené řešení (CONFLICT-1): samostatný `CoachingRelationship`, v UI jen odvozený stav „Coached“, nikdy čtvrtá uložená hodnota režimu. **Čeká na podpis vlastníka.**

## 2. PROPOSED (čeká na rozhodnutí)

- **Rozhodnutí M0 A–G:** sporty sportovce, profil pro každý sport, Coached jako vztah, izolace enginů, žádné automatické vazby mezi sporty, aktivní sport, vlastnictví session.
- **ADR-0012** (DRAFT) a **ADR-0011** (PROPOSED, mimo `main`).
- **Třídy změn MINOR/MAJOR:** MAJOR změna bloku nikdy automaticky.
- **Označení v UI**, aby se dvě „Expert“ nepletla:

  | Dimenze                  | Interní hodnoty                    | Návrh textu v UI                                                                                                                   |
  | ------------------------ | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
  | Úroveň (pro každý sport) | BEGINNER / INTERMEDIATE / ADVANCED | **Začátečník / Pokročilý / Expert** (nadpis „Tvoje úroveň v silovém tréninku“)                                                     |
  | Režim ovládání (jeden)   | GUIDED / ADAPTIVE / EXPERT         | **„Kdo rozhoduje o změnách plánu“: Vostivo rozhoduje · Vostivo navrhuje · Rozhoduji já**. Slovo „Expert“ se v UI režimu nepoužije. |

  Interní enumy se nemění (M1 nic nepřejmenovává). Texty jsou návrh k UX schválení.

## 3. Vyžaduje odbornou validaci (kvalifikovaný trenér)

- **Metodika a čísla:** pásma objemu a strop na trénink, příspěvky cviků k partiím, opakování, RIR a pauzy podle role, rampy zahřívacích sérií, zvýšení zátěže po 1 nebo 2 trénincích, deload, návrat po pauze, úpravy mezi bloky, politika pro začátečníka na 4–5 dní (interní metodické review, nepublikováno).
- **12 ukázkových programů P01–P12.** Jejich „PASS“ je **jen automatická kontrola pravidel** (objem, frekvence, vzory, čas). **Není to odborné schválení programu.**
- Všechny numerické heuristiky zůstávají **PROVISIONAL / NEEDS REVIEW**.

## 4. Otevřené otázky ADR-0012

| #       | Otázka                                                           | Doporučení                      |
| ------- | ---------------------------------------------------------------- | ------------------------------- |
| OQ-12-1 | Neměnnost `owning_domain`: trigger v DB, nebo jen aplikace?      | trigger a test                  |
| OQ-12-2 | `programs.owning_domain` už v M1?                                | ano                             |
| OQ-12-3 | DB kontrola, že výsledky Strength patří jen ke STRENGTH session? | v M1 kontrola v aplikaci a test |
| OQ-12-4 | Jedna aktivní session napříč sporty vynucená DB už v M1?         | ne, rozhodnout v M2             |
| —       | Hodnoty enumu v M1                                               | jen `STRENGTH`                  |

## 5. Co zbývá do M0 PASS

1. ~~Dodat originál V1~~ **hotovo 2026-12-14** (sloučeno, Annex A).
2. Podepsat CONFLICT-1 a CONFLICT-2.
3. Rozhodnout M0-OPEN-2..8 (minimálně: přijetí ADR-0011 D1–D6/D12, jedna aktivní session napříč sporty).
4. Schválit texty v UI (§2).
5. Dostat dokumentaci na `main` přes PR, který reviewuje vlastník (zatím jen lokální commity).

## 6. Co zbývá do M1 GO

1. M0 PASS (§5).
2. ADR-0012 ve stavu ACCEPTED (OQ-12-1..4).
3. Schválený M1 kontrakt (`docs/engineering/M1-SLICE-1-HANDOFF.md` §1): aditivní migrace, testy, otisk dat na kopii QA DB, HW regrese, živá QA DB se bez souhlasu nemigruje.
4. Technické podmínky: **splněno** (D-SYNC-1 `9df1ad2`, D-MIG-1 `2d5bbf2` na `main`).

**Generátor (M4): NO-GO**, dokud nebude odborná validace (§3) a katalog V2.

## 7. Finální schvalovací tabulka M0 (jedno kolo, připraveno 2026-12-14)

> Sloupec „Stav dnes“ odráží stav 2026-12-14. **Aktuální stav po schválení 2026-12-15 je v §8.**

**Jak číst sloupce:**

- **Stav dnes:** APPROVED znamená schváleno už dříve (stačí potvrdit); PROPOSED čeká na rozhodnutí.
- **Rozhodnutí:** vlastník vyplní ANO / NE / ZMĚNA.

Nic z PROPOSED není schváleno, dokud to vlastník výslovně nepotvrdí.

| #   | Bod                                                       | Doporučení                                                                                                                                                    | Stav dnes                                        | Rozhodnutí |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ---------- |
| 1   | CONFLICT-1 Coached                                        | `CoachingRelationship`, ne režim produktu; v UI jen odvozený stav „Coached“                                                                                   | PROPOSED (V1 §1.5 vs MS-11)                      |            |
| 2   | Úroveň BEGINNER / INTERMEDIATE / ADVANCED pro každý sport | beze změny                                                                                                                                                    | APPROVED (MS-8, MS-10; 2026-12-11), jen potvrdit |            |
| 3   | ProductControlMode oddělený od úrovně                     | beze změny; v UI „Kdo rozhoduje o změnách plánu“                                                                                                              | APPROVED oddělení (MS-8); **texty UI PROPOSED**  |            |
| 4   | CONFLICT-2 terminologie stavů                             | DESIGNED / IMPLEMENTED / TESTED (PC) / TESTED (HW) / BLOCKED / FUTURE                                                                                         | PROPOSED                                         |            |
| 5   | M0-OPEN-2 ADR-0011                                        | přijmout D1–D6 a D12, FF detaily později                                                                                                                      | PROPOSED                                         |            |
| 6   | M0-OPEN-3 jedna ACTIVE session napříč sporty              | ano, jako pravidlo aplikace; DB vynucení až v M2 (bod 15)                                                                                                     | PROPOSED                                         |            |
| 7   | M0-OPEN-4 Today                                           | dominantní aktivní sport + kompaktní řádek „dnes také“                                                                                                        | PROPOSED                                         |            |
| 8   | M0-OPEN-5 cross-sport                                     | jen varování o kolizích v rozvrhu                                                                                                                             | PROPOSED                                         |            |
| 9   | M0-OPEN-6 přejmenování `experienceMode`                   | alias zdokumentovat v ADR-0012, přejmenovat v M2                                                                                                              | PROPOSED                                         |            |
| 10  | M0-OPEN-7 warm-up / cooldown                              | warm-up doporučený a přeskočitelný, cooldown volitelný, nic neblokuje Finish                                                                                  | PROPOSED                                         |            |
| 11  | M0-OPEN-8 a zásadní změny bloku                           | MINOR (zátěž a opakování v předpisu) smí GUIDED automaticky; MAJOR (cvik, série, frekvence, deload, struktura) vždy se schválením sportovce nebo trenéra      | PROPOSED                                         |            |
| 12  | Začátečníci                                               | plnohodnotná cílová skupina V2 (MS-19, M5); řádek o cílovém uživateli v `CLAUDE.md` upravit při M2                                                            | PROPOSED                                         |            |
| 13  | OQ-12-1 neměnnost domény                                  | DB trigger `BEFORE UPDATE OF owning_domain` na `workout_sessions` i `programs` + pravidlo aplikace (ADR-0012 R1)                                              | PROPOSED                                         |            |
| 14  | OQ-12-2 `programs.owning_domain`                          | už v M1 (R2)                                                                                                                                                  | PROPOSED                                         |            |
| 15  | OQ-12-3 a OQ-12-4                                         | ochrana Strength 4 vrstvami v aplikaci, DB trigger až s druhou doménou; žádné DB omezení jedné ACTIVE session v M1 (konflikt s Occurrence Authority) (R3, R7) | PROPOSED                                         |            |
| 16  | Kompatibilita klientů                                     | mobil v M1 `owningDomain` **neposílá** (starý server by odmítl celou dávku kvůli `forbidNonWhitelisted`) (R4)                                                 | PROPOSED                                         |            |
| 17  | Migrace a rollback                                        | jedna dopředná migrace s `lock_timeout 5s`; rollback = revert kódu; nejdřív kopie QA DB a čistá DB; živá QA a dogfood jen se zvláštním souhlasem (R5)         | PROPOSED                                         |            |
| 18  | Index `performed_exercises(workout_session_id)`           | samostatná migrace a commit v M1 větvi, před doménovou migrací; ne ve stejném souboru (R6)                                                                    | PROPOSED                                         |            |
| 19  | ADR-0012                                                  | ze stavu DRAFT na ACCEPTED s R1–R7                                                                                                                            | PROPOSED                                         |            |
| 20  | Dokumentace na `main`                                     | PR z `docs/multisport-product-contract`, review vlastníkem (push a PR jen s výslovným souhlasem)                                                              | PROPOSED                                         |            |

- **M0 PASS** nastane po potvrzení bodů 1–12 a dokončení bodu 20.
- **M1 GO** nastane po M0 PASS a schválení bodů 13–19 (+ M1 kontrakt v `docs/engineering/M1-SLICE-1-HANDOFF.md` §1).

## 8. Záznam schválení vlastníka (2026-12-15)

**Původ:** výslovné písemné potvrzení vlastníka projektu v písemném zadání ze dne 2026-12-15. Text doslovně:

> „Schvaluji doporučený produktový a architektonický směr VOSTIVO V2 M0. Souhlasím s oddělením sportovních úrovní od režimů ovládání, Coached jako CoachingRelationship, pravidly pro více sportů, schvalováním významných změn programu a řízenou přestavbou současné aplikace. Souhlasím s technickým směrem ADR-0012, včetně zachování kompatibility starých klientů a ochrany Strength dat. Požaduji bezpečné řešení konfliktů aktivních workoutů mezi zařízeními a samostatný rollout indexové migrace. Schvaluji přípravu dokumentačního PR k review. Samotný merge, zásahy do chráněných QA dat, produkční migrace a deployment zůstávají bez samostatného souhlasu zakázané. Sportovní metodika VATE zůstává před produkční implementací předmětem odborného review.“

**Jak se záznam vykládá:**

- Je to autoritativní potvrzení **produktového a architektonického směru**, ne automatické schválení všech technických detailů.
- **APPROVED** = bod je v textu výslovně pokrytý (nebo byl schválen dříve, s doloženým datem).
- **APPROVED (směr)** = schválen cíl nebo směr; konkrétní znění nebo detail vlastník v konečné podobě neviděl, takže zůstává PROPOSED.
- **PROPOSED** = text schválení bod nepokrývá; čeká na výslovné rozhodnutí.
- Vědecká čísla VATE (objemy, RIR, progresní kroky, deload prahy) **nejsou** schválena; zůstávají v odborném review.

| #   | Bod                                                                | Stav po 2026-12-15                                                                                                                                        | Opora v textu schválení                                                                             |
| --- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1   | CONFLICT-1 Coached = `CoachingRelationship`                        | **APPROVED**                                                                                                                                              | „Coached jako CoachingRelationship“                                                                 |
| 2   | Úroveň BEGINNER / INTERMEDIATE / ADVANCED pro každý sport          | **APPROVED** (2026-12-11, potvrzeno 2026-12-15)                                                                                                           | „oddělením sportovních úrovní“                                                                      |
| 3   | ProductControlMode (Guided / Adaptive / Expert) oddělený od úrovně | **APPROVED**; texty UI („Kdo rozhoduje o změnách plánu“) **PROPOSED**                                                                                     | „od režimů ovládání“                                                                                |
| 4   | CONFLICT-2 terminologie stavů                                      | **PROPOSED**                                                                                                                                              | nepokryto                                                                                           |
| 5   | M0-OPEN-2 přijetí ADR-0011 D1–D6, D12                              | **PROPOSED**                                                                                                                                              | obecný „architektonický směr“ nestačí na přijetí konkrétního ADR                                    |
| 6   | M0-OPEN-3 jedna ACTIVE session napříč sporty                       | **APPROVED (směr)** s podmínkou: jednoznačné UX aktivního workoutu **a bezpečné řešení offline konfliktů mezi zařízeními**; způsob vynucení PROPOSED (M2) | „pravidly pro více sportů“; „Požaduji bezpečné řešení konfliktů aktivních workoutů mezi zařízeními“ |
| 7   | M0-OPEN-4 Today: dominantní aktivní sport + „dnes také“            | **APPROVED (směr)**; vizuální návrh v M2                                                                                                                  | „pravidly pro více sportů“                                                                          |
| 8   | M0-OPEN-5 cross-sport jen rozvrhové kolize                         | **APPROVED (směr)**                                                                                                                                       | „pravidly pro více sportů“                                                                          |
| 9   | M0-OPEN-6 přejmenování `experienceMode`                            | **PROPOSED**                                                                                                                                              | nepokryto                                                                                           |
| 10  | M0-OPEN-7 warm-up / cooldown                                       | **PROPOSED** (metodika VATE v odborném review)                                                                                                            | nepokryto                                                                                           |
| 11  | M0-OPEN-8 zásadní (MAJOR) změny bloku vždy se schválením           | **APPROVED**; hranice MINOR/MAJOR v číslech zůstává ve VATE review                                                                                        | „schvalováním významných změn programu“                                                             |
| 12  | Začátečníci jako plnohodnotná cílová skupina V2                    | **PROPOSED**                                                                                                                                              | nepokryto                                                                                           |
| 13  | OQ-12-1 neměnnost `owning_domain` (trigger + aplikace)             | **APPROVED (směr)**: neměnnost; konkrétní trigger PROPOSED                                                                                                | „technickým směrem ADR-0012“                                                                        |
| 14  | OQ-12-2 `programs.owning_domain` v M1                              | **APPROVED (směr)**                                                                                                                                       | „technickým směrem ADR-0012“                                                                        |
| 15  | OQ-12-3/4 ochrana Strength progrese; žádné DB omezení ACTIVE v M1  | **APPROVED (směr)**: ochrana Strength dat a bezpečné řešení konfliktů; 4 konkrétní vrstvy PROPOSED                                                        | „ochrany Strength dat“; „bezpečné řešení konfliktů“                                                 |
| 16  | Kompatibilita starých klientů (M1 mobil neposílá `owningDomain`)   | **APPROVED** (cíl); technika R4 je součástí ADR textu                                                                                                     | „zachování kompatibility starých klientů“                                                           |
| 17  | Migrace a rollback (R5)                                            | **APPROVED (směr)**; každá produkční migrace a zásah do QA dat dál vyžaduje **samostatný souhlas**                                                        | „produkční migrace … bez samostatného souhlasu zakázané“                                            |
| 18  | Index `performed_exercises(workout_session_id)`                    | **APPROVED: samostatný rollout** (vlastní PR a vlastní nasazení, ne v jedné dávce s doménovou migrací)                                                    | „samostatný rollout indexové migrace“                                                               |
| 19  | ADR-0012 → ACCEPTED                                                | **DIRECTION APPROVED, text DRAFT.** Konečné znění R1–R7 vlastník neviděl jako finální text; přijetí ADR vyžaduje výslovné „ACCEPTED“                      | „Souhlasím s technickým směrem ADR-0012“                                                            |
| 20  | Dokumentační PR                                                    | **Příprava APPROVED; PR READY lokálně.** Push a vytvoření PR na remote vyžadují samostatný výslovný souhlas; merge je zakázán bez souhlasu                | „Schvaluji přípravu dokumentačního PR k review“                                                     |
| —   | Varianta B (řízená přestavba, žádný rebuild)                       | **APPROVED**                                                                                                                                              | „řízenou přestavbou současné aplikace“                                                              |

**Co zbývá do formálního M0 PASS:**

1. Výslovně rozhodnout body **4, 5, 9, 10, 12** a texty UI z bodu 3.
2. Bod 20: souhlas s push a vytvořením PR, review a merge (merge jen se samostatným souhlasem).

**Co zbývá do M1 GO (implementace ADR-0012):** M0 PASS, výslovné „ADR-0012 ACCEPTED“ (bod 19) a M1 kontrakt (`docs/engineering/M1-SLICE-1-HANDOFF.md` §1).

**Co je odblokované už nyní (s autorizací implementace):** samostatný blok **indexové migrace** (bod 18). Nezávisí na otevřených bodech M0 a jeho rollout je výslovně schválen jako samostatný. Implementace, migrace a nasazení přesto vyžadují samostatný pokyn.

## 9. Zbývající rozhodnutí k M0 PASS (stav 2026-12-15, po opravném review)

Ověřeno proti §8, produktovému modelu, ADR-0011 (PROPOSED, větev `docs/functional-fitness-architecture`), ADR-0012 a kontraktu. **Doporučení nejsou schválení.**

| #   | Rozhodnutí                       | Doporučení                                                                                                                                                                                | Stav                        |
| --- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| 4   | Terminologie stavů               | ponechat šest podrobných stavů z V1 (DESIGNED / IMPLEMENTED / TESTED (PC) / TESTED (HW) / BLOCKED / FUTURE)                                                                               | NEEDS OWNER DECISION        |
| 5   | Rozsah přijetí ADR-0011          | přijmout jen hranice Shared Core (D1–D6, D12); FF detaily schvalovat při vývoji Functional Fitness                                                                                        | NEEDS OWNER DECISION        |
| 9   | `experienceMode` → `productMode` | alias zdokumentovat v ADR-0012; kompatibilní přejmenování v onboarding etapě (M2)                                                                                                         | NEEDS OWNER DECISION        |
| 10  | Warm-up / cooldown               | warm-up doporučený a přeskočitelný, cooldown volitelný, nic neblokuje Finish                                                                                                              | NEEDS OWNER DECISION        |
| 12  | Začátečníci                      | plně podporovat v produktu                                                                                                                                                                | NEEDS OWNER DECISION        |
| 3b  | Texty režimů v UI                | v UI jasně oddělit úroveň sportovce („Úroveň: Začátečník / Pokročilý / Expert“) od řízení programu („Kdo rozhoduje o změnách plánu: Vostivo rozhoduje · Vostivo navrhuje · Rozhoduji já“) | NEEDS OWNER DECISION        |
| 19  | ADR-0012 konečné znění R1–R7     | přijmout jako ACCEPTED                                                                                                                                                                    | NEEDS OWNER DECISION (text) |
| 20  | Dokumentační PR                  | push větve a vytvoření PR k review; merge samostatně                                                                                                                                      | NEEDS OWNER AUTHORIZATION   |

Po rozhodnutí bodů 4, 5, 9, 10, 12, 3b a dokončení bodu 20 je **M0 PASS**. **M1 GO** navíc vyžaduje bod 19 a M1 kontrakt. **M1-PRE (index)** na M0 PASS nečeká; vyžaduje jen autorizaci implementace (provedeno: PR #11).

## 10. Záznam schválení vlastníka (2026-12-17) — M0 rozhodnutí kompletní (PASS 2026-12-18, §11)

Znění vlastníka (2026-12-17), doslovně s jedinou výjimkou: v bodě 5 je vynechaná obchodní (go-to-market) věta, označená `[…]`. Plné znění je v interním záznamu vlastníka mimo veřejný repozitář:

> „Jako vlastník projektu Vostivo tímto schvaluji dokončení M0 v následujícím rozsahu:
>
> 1. Terminologie šesti stavů: DESIGNED / IMPLEMENTED / TESTED (PC) / TESTED (HW) / BLOCKED / FUTURE.
> 2. ADR-0011: Přijímám hranice Shared Core D1–D6 a D12. Podrobnosti Functional Fitness zůstávají na další samostatnou fázi.
> 3. experienceMode: V M1 zachovat kompatibilitu a stávající pojmenování. Přejmenování a potřebné změny kontraktů řešit až v M2.
> 4. Warm-up / cooldown: Warm-up je doporučený a přeskočitelný. Cooldown je volitelný. Tyto kroky nesmí blokovat dokončení workoutu.
> 5. Začátečníci: Produkt je musí plnohodnotně podporovat. […]
> 6. UI: Oddělit úroveň sportovní zkušenosti od režimu rozhodování o změnách tréninkového plánu.
> 7. ADR-0012: Schvaluji pravidla R1–R7 s upřesněními C1–C4 podle posledního technického review.
>
> Podmínky schválení:
>
> - C1: Produkční unsafe casts jsou 6, ne 7.
> - C2: Zachovat stávající OCC-DATA test, v M2 doplnit skutečný cross-device offline konflikt.
> - C3: Nové M1 migrace vzniknou až na správném migračním základu po 0023.
> - C4: Typovaná čtečka musí zachovat přijímané historické snapshoty, neměnit existující API chování a bezpečně řešit nevalidní data.“

Stejným pokynem vlastník autorizoval push dokumentační větve s jedním Draft PR (2026-12-18 upřesněno: jen veřejně bezpečná verze, §11) (bez merge) a merge PR #11 (M1-PRE) po finálním review. Migrace živých databází a deployment schváleny **nejsou**.

### 10.1 Stav bodů po 2026-12-17

| #   | Rozhodnutí                      | Schválené znění (zkráceně)                                                                       | Stav                                               |
| --- | ------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| 4   | Terminologie stavů (CONFLICT-2) | šest stavů DESIGNED / IMPLEMENTED / TESTED (PC) / TESTED (HW) / BLOCKED / FUTURE                 | APPROVED 2026-12-17                                |
| 5   | Rozsah ADR-0011                 | přijaty jen hranice Shared Core D1–D6 a D12; D7–D11, D13, D14 (detaily FF) zůstávají PROPOSED    | APPROVED 2026-12-17 (částečné přijetí ADR-0011)    |
| 9   | `experienceMode`                | v M1 beze změny názvu i kontraktů; přejmenování v M2                                             | APPROVED 2026-12-17                                |
| 10  | Warm-up / cooldown              | warm-up doporučený a přeskočitelný, cooldown volitelný, nikdy neblokují Finish                   | APPROVED 2026-12-17 (pravidlo, neimplementováno)   |
| 12  | Začátečníci                     | plná podpora v produktu                                                                          | APPROVED 2026-12-17                                |
| 3b  | Texty režimů v UI               | oddělit úroveň sportovní zkušenosti od režimu rozhodování o změnách plánu (konkrétní texty v M2) | APPROVED 2026-12-17 (princip)                      |
| 19  | ADR-0012                        | R1–R7 + C1–C4                                                                                    | ACCEPTED 2026-12-17                                |
| 20  | Dokumentační PR                 | push + jeden Draft PR, merge samostatně                                                          | DONE 2026-12-18 (Draft PR, veřejně bezpečná verze) |

### 10.2 Upřesnění C1–C4 (součást přijetí ADR-0012)

- **C1:** produkčních `as WorkoutPrescriptionV1` přetypování je **6** (`workout-command-mapping.ts` 1×, `progress-read.service.ts` 2×, `progression-evaluation.service.ts` 2×, mobilní `prescription-compat.ts` 1×). Druhý dřívější „výskyt“ v `prescription-compat.ts` je komentář.
- **C2:** v M1 je důkazem zachování sérií mezi zařízeními existující integrační test `OCC-DATA` (`apps/api/src/workout/occurrence-authority.integration.test.ts`); musí zůstat zelený. Skutečný test konfliktu dvou zařízení offline přibude v M2 spolu s vynucením jedné aktivní session.
- **C3:** M1 migrace se generují až z `main` obsahujícího 0023 (PR #11, merge `c82af51`), protože Drizzle aplikuje jen migrace s novějším `when` než poslední aplikovaná. Žádná M1 migrace nejde do release, dokud není 0023 samostatně nasazena a ověřena (rollout checklist: `docs/engineering/MIGRATION-0023-ROLLOUT.md`).
- **C4:** typovaná čtečka přijme každý historický snapshot, který je přijímán dnes, nemění existující API chování a nevalidní data řeší typovaným výsledkem místo pádu na přetypování (chování po místech: `docs/engineering/M1-SLICE-1-HANDOFF.md` §3).

### 10.3 Co je schváleno, ale není implementováno

Schválení se týká pravidel a směru. **Nic z ADR-0012 není implementováno** (žádný `TrainingDomain`, žádná čtečka, žádný sloupec `owning_domain`, žádná M1 migrace). Implementovaný a sloučený je jen M1-PRE index (PR #11); na žádné živé DB (QA, dogfood) migrace 0023 neběžela. Warm-up/cooldown pravidlo, texty UI (3b) a přejmenování `experienceMode` jsou FUTURE.

### 10.4 Co zbývá do M1 GO

1. Merge dokumentačního PR do `main` po review (kritérium M1 č. 4 v `VOSTIVO_V2_PRODUCT_MODEL.md` §5).
2. M1 Slice 1 (typovaná čtečka, bez migrace) může začít po bodu 1 a výslovné autorizaci implementace.
3. Slice s migrací `owning_domain` až po samostatném rolloutu a ověření 0023 (C3).

## 11. Veřejná verze dokumentace (2026-12-18)

Repozitář je veřejný. Vlastník 2026-12-18 schválil variantu PUBLIC-SAFE DOCUMENTATION: na `main` jdou jen technické a produktové dokumenty potřebné pro M1. Interní podklady (konkurenční a tržní analýzy, cenové hypotézy, go-to-market, tréninková metodika VATE a její vzorové programy, interní build-vs-rebuild analýza) zůstávají mimo veřejný repozitář. Jejich nezbytný technický obsah je vyčleněn do:

- [`docs/engineering/MIGRATION-0023-ROLLOUT.md`](../engineering/MIGRATION-0023-ROLLOUT.md): samostatný rollout migrace 0023;
- [`docs/engineering/M1-SLICE-1-HANDOFF.md`](../engineering/M1-SLICE-1-HANDOFF.md): M1 kontrakt a handoff M1 Slice 1.

Zmínky o interním review nebo analýze výše jsou jen kontext. Každá podmínka pro M1 je popsaná ve veřejných dokumentech.
