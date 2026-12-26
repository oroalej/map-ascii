# Naga ambient dialogue

The catalog contains 749 entries: 586 short, fictional ordinary scenes in 18 categories (275 one-speaker utterances and 311 exchanges), 5 for someone who is clicked, 48 peddler calls, 52 cheers for events and seasons, 33 for the street works, a road accident, crowds, streets in the evening, the landfill and the yard of road machines, 7 for a storm, 1 for a street under running water, 2 for the storm drains, 2 for a house fire, 4 of a parking attendant and 7 of the people at a parking lot, and 2 for a traffic enforcer. The counts in the dated sections below are those of their day. All spoken lines include Central Bikol, English and Tagalog. These are illustrative moments, not quotations from residents or claims about actual businesses, products, fares or timetables.

New scripts are original compositions. [Jon Epstein's *Standard Bikol* (Peace Corps, 1967)](https://files.eric.ed.gov/fulltext/ED018772.pdf) supplies grammatical reference for actor/goal focus, pronouns, questions and demonstratives. [Malcolm Mintz's *Bikol Dictionary* (University of Hawaii Press, 1971)](https://manifold.uhpress.hawaii.edu/projects/bikol-dictionary) supplies lexical reference. Existing catalog entries retain their original sources. A reference supports language forms; it does not attest each authored sentence.

Structural validation checks the exact count, category allocation, translations, speaker slots and duplicate complete scripts. Editorial review checks meaning, concise wording, age suitability and context. Native-speaker review has **not** occurred; idiomatic wording remains a content follow-up. No native-language approval is implied by a source citation.

## Independent expression edit (2026-10-02)

The owner requested spontaneous remarks and emotional expressions without obligatory replies. Exactly the approved 40 IDs now use `delivery: "utterance"`; all remaining entries use `delivery: "exchange"`. Participant slots remain distinct from line count: a vendor can say goodbye alone from slot 1, and a receiver can celebrate a catch from slot 1. All four place reactions are now genuinely solitary observations; the old `talk-visit` ID is retained with the looking mechanism.

Fourteen utterances were rewritten; the other converted scenes retain a self-contained existing line. Examples include happiness during a walk, enjoying a breeze, resting, waiting alone and appreciating a place. No question requiring an answer is left behind by truncation. Functional direction and vendor-order scripts retain complete replies. Existing greeting periods, contextual anchors and weather/event restrictions still apply.

The happiness wording in `plans-done` uses maugma, also found in [Kerwin Orville Tate's original Bikol essay, Solo trip](https://magbikolkita.com/layason-officer/solo-trip/). This establishes written word-family usage, not local spoken approval of the authored sentence. Existing lexical and grammatical references remain applicable. The revised rest wording uses the previously reviewed magpahingalo family. Preserve the owner's Halaton correction.

The renderer can choose a quiet expression instead of speech. These quiet episodes are not extra catalog entries. Walking remarks preserve walking; stationary expressive episodes can use a small gesture or attentive pause. The tracked [catalog](dialogue.json) is the complete current inventory, including delivery, speaker slots and all three languages. The editorial criteria and changes are summarized below.

The weather-warm ID is retained from the plan but describes daylight, because the simulation has no measured temperature. School and weekend dialogue expresses fictional plans without asserting school hours or the current weekday. Common loanwords such as fountain and monumento are intentional. Direction remarks require a nearby mapped anchor and do not provide route instructions.

The tracked [local usage audit](dialogue-usage-review.md) records a decision and evidence for all 100 IDs from the earlier conversational review. Read it alongside the current catalog: its paired-turn descriptions predate the independent-expression edit. The current catalog's 40 utterances and 60 exchanges supersede those historical line counts.

Following the project owner's feedback that "andam" was unfamiliar in their childhood usage, all six occurrences across five exchanges were replaced with context-specific wording. The companion question became "Madya na?" ("Shall we go?"); translations follow the revised meaning. Dictionary attestation alone does not establish locally familiar everyday usage.

The owner corrected "Hulaton" to "Halaton" in "Halaton taka digdi." Preserve this correction in future edits; the English and Tagalog meanings remain unchanged. This feedback covers this wording, not approval of the entire catalog.

## Historical conversational edit (before independent expressions)

A second editorial pass reviewed all 100 exchanges as paired speech and revised 63. The original wording often repeated a prompt without adding a useful reply, switched topics abruptly, or sounded more like a phrasebook than a brief encounter. This pass is an editorial improvement, not native-speaker certification.

The review checks each exchange for:

- A reply that answers, acknowledges or sensibly follows the first turn. Avoid adding an unanswered question to the final turn. A vendor checking a price may explicitly ask the customer to wait; the script does not invent a number to close the exchange.
- Short spoken wording and useful variation. Greeting reciprocation, quantity confirmation and a simple thank-you remain appropriate; replacing every repetition would make those less natural.
- English and Tagalog that preserve the same request, answer, tense and tone instead of mechanically copying the Bikol sentence structure.
- Fit with the actual speaker and scene. The passer offers the ball; the receiver calls for it. A nearby stall does not establish a food menu. Weather remarks use the modeled light, wind or rain rather than claiming a measured temperature or ambient silence.
- No invented local slang, prices, route details or kinship. Familiarity cannot be established by a dictionary entry alone. The owner's preference to avoid "andam" is retained.

Examples of the revised conversational intent:

| Exchange | Before | After |
| --- | --- | --- |
| Morning walk | "You're early today!" / "I'm just taking a walk." | "Out for a walk already?" / "Yes, before breakfast." |
| Practice | "Let's practice again." / "Okay, let's practice." | "Let's practice again." / "Okay, you first." |
| Waiting for someone | "I'll wait here." / "Thanks for waiting." | "I'll wait for you here." / "Okay, I'll be back." |
| Familiar place | "Do you come here often?" / "Yes." | "Do you come here often?" / "Yes, I come here for walks." |

At this stage, the catalog had 100 scenes and 199 turns with the same category allocation; this count predates the independent-expression edit above. IDs, speaker slots, event conditions and timing were preserved during that conversational pass. Some legacy IDs (for example, `food-smell` and `farewell-thanks`) identify revised situations; they are stable identifiers, not literal descriptions of the current lines. The current three-language inventory is in [dialogue.json](dialogue.json), and the [local usage audit](dialogue-usage-review.md) retains the per-ID editorial decisions and evidence limits.


## Local usage follow-up

A further pass reviewed every exchange against identifiable local speech, Naga-authored writing, regional published Bikol and grammar references. It revised 20 exchanges (25 turns), including the remaining halat-family inconsistencies, deliberate-looking wording and shorter hungry/tired replies. The owner's Halaton correction and preference to avoid andam remain in force.

[The local usage audit](dialogue-usage-review.md) records the evidence, its limits and a retain/revise decision for all 100 IDs. Actual local examples support several word families. None of those sources certifies our complete authored exchanges or establishes how frequently people use them. Independent review of the complete catalog by a Naga speaker remains pending. References are used as language evidence; no news claim or factual detail from those sources is incorporated into the simulation.

## Heat and clearing scenes (2026-10-07)

Four weather IDs bring the current inventory to 104 scenes (42 utterances and 62 exchanges), with weather increasing from eight to twelve; other categories retain their counts. Historical audit totals above describe their original inventories.

- `weather-heat-rest` combines ABANG/INIT (intensifier and heat) with DIGDI/SANA/KITA (here, just, inclusive we) as a brief rest exchange.
- `weather-heat-here` uses the MA- adjective of INIT, also attested as mainit in the LALO NA and MEDIO examples, with DIGDI.
- `weather-clearing-leave` combines MAYO/NA/NIN/URAN (there is none, now, indefinite marker, rain) and SIGE NA (go ahead).
- `weather-clearing-linger` combines DIGDI/PA/AKO (here, still, I) as an independent observation.

Every word was checked against Mintz's 1971 dictionary, downloaded from its University of Hawaii Press Manifold page. Stress marks are omitted following the existing catalog convention; no new spellings are inferred. These are original fictional compositions, with English and Tagalog meanings rather than literal quotations. Native-speaker review remains pending. The proposed fierce-sun and renewed-rain warnings were omitted in favor of these short supported compositions. Heat is the shared dry/high-sun midday rule, not measured temperature; clearing lines belong only to current post-rain shelter countdowns.

## Requested event cheer

A tap near a running event reuses the first authored cheer for the running event's occasion (`cheer-viva-la-virgen` for procession taps). Its authored wording and source remain those of the selected event entry. English and Tagalog translations are illustrative. A request-only adapter retains that entry's id and text while ordinary conversation never selects it. No duplicate catalog line is added. The existing 104 scenes and all fifteen ordinary profile counts remain unchanged. Jeepney riders are not available, so no transit-call line is added.

## Parking attendant calls (2026-12-24)

Four original one-speaker lines for whoever waves cars about at a mall's parking lot, with seven other wordings. The profiles `parking-full` and `parking-guide` are request-only, so nobody else says them; the second is for a car that backs up. The attendant is illustrative: no source was found that says the malls of Naga have one.

| ID | Bikol | Context |
| --- | --- | --- |
| parking-full-no-room | Pano na! / Mayo nang bakante! / Pano na digdi, pasensya na! | no free bay |
| parking-full-wait | Halat nguna, pano pa! / Mayo pang bakante, halat nguna! / Halat nguna, dikit na sana! | no free bay |
| parking-guide-back | Sige, atras! Luway-luway sana! / Atras pa, dikit na sana! / Luway sana... sige, diretso! | a car backs up |
| parking-guide-hold | Halat nguna, igwa nin nag-aatras! / Halat, may nag-aatras digdi! | a car backs up |

- **Pano**, not the Tagalog "puno": Mintz has PANO' as "full, crowded". Without its accent it is spelled like "pano" (how), which the exclamation keeps apart. That people of Naga shout it at a parking lot is not verified.
- **Nguna**, not the Tagalog "muna", though Mintz has HALAT MU'NA for "wait a minute": a Bikol line has no Tagalog word where Bikol has its own. HALAT, ATRAS with MAG- ("to back up") and LUWAY-LUWAY ("slowly, carefully") are in Mintz. "Nag-aatras" follows the pack's other progressive forms (naglalakaw); that form of this loanword is not attested.
- "Halat nguna, igwa nin nag-aatras!" takes its situation, not its words, from a [2025 Daily Tribune column](https://tribune.net.ph/2025/04/13/tales-from-the-guardian-of-the-slot), whose attendant wears a reflective vest, whistles, waves and stops traffic with "Wala munang dadaan. May umaatras dito." The column names no city.
- The other wordings use only words that the rest of the catalog has already (bakante, diretso, dikit na sana, pasensya na).
- Native-speaker review has not occurred. With these the catalog has 654 of 800 entries.

### Those who came by car (2026-12-25)

Seven original one-speaker lines, with ten other wordings, for people on foot at any parking lot who aren't alone. The profiles are request-only: `parking-in` on the way from the car, `parking-out` on the way back to it, and `parking-bags` for those who carry something.

| ID | Bikol | Context |
| --- | --- | --- |
| parking-in-found | Hay salamat, may bakante palan! / Marhay ta may bakante pa digdi! / Hay salamat, nakaparada na kita! | just parked |
| parking-in-remember | Dai ta paglingawan, digdi an awto! / Digdi kita nagparada, ha? Dai paglingawan! | just parked |
| parking-in-forgot | Nalingawan ko an listahan sa awto! / Halat, nalingawan ko an eco bag! | just parked |
| parking-out-where | Hain na daw an awto ta? / Garo yaon duman an awto ta... / Digdi daw kita nagparada? | back to the car |
| parking-out-there | Uy, yaon palan duman an awto ta! | back to the car |
| parking-out-home | Puli na kita, pagal na ako! / Lunad na kita, puli na! | back to the car |
| parking-bags-heavy | Kagabat kan mga binakal ta! / Kadakul kan binakal ta! / Saro sana an yaon sa listahan ta! | with what they bought |

- Bikol's own words throughout: paglingawan (not kalimutan), hain (nasaan), digdi (dito), binakal (binili), kagabat (bigat), puli (uwi), lunad (sakay). "Awto", "nagparada", "bakante" and "eco bag" are loans.
- "Nakaparada" and "nagparada" follow the pack's other verb forms; for this loanword they are not attested. Native-speaker review has not occurred. With these the catalog has 661 of 800 entries.

## Street peddler calls (2026-10-08)

The 104 legacy scenes remain intact. Added 21 original one-speaker peddler utterances: two plain calls per seven goods, four weather calls, two hover calls and one departure line. Main's six event cheers are also retained. They brought the catalog to 131 entries. All include Bikol, English and Tagalog. Sources explain trades and language forms; native-speaker review has not occurred. Takatak sells candy only as a conservative simulation choice under Ordinance 2021-004, without claiming a blanket ambulant ban.

| ID | Bikol | Context |
| --- | --- | --- |
| peddler-taho-1 | Tahoo!! Tahoo!! | taho |
| peddler-taho-2 | Taho kamo diyan! | taho |
| peddler-balut-1 | Baluuut! Penoy! | balut |
| peddler-balut-2 | Balut! Mainit pa! | balut |
| peddler-sorbetes-1 | Sorbetes! Sorbetes! | sorbetes |
| peddler-sorbetes-2 | Sorbetes, suki! | sorbetes |
| peddler-bote-dyaryo-1 | Bote, dyaryo, bakal, plastik! | bote-dyaryo |
| peddler-bote-dyaryo-2 | Bote! Dyaryo! Bakal! | bote-dyaryo |
| peddler-fishball-1 | Fishball! Kikiam! Kwek-kwek! | fishball |
| peddler-fishball-2 | Tusok na, suki! | fishball |
| peddler-kakanin-1 | Suman! Puto! Biko! | kakanin |
| peddler-kakanin-2 | Suman! Ibos! Puto digdi! | kakanin |
| peddler-takatak-1 | Takatak-takatak! | takatak |
| peddler-takatak-2 | Kendi, suki! Kendi! | takatak |
| peddler-heat-sorbetes | Sorbetes! Malipot! | sorbetes |
| peddler-rain-balut | Balut, mainit pa sa uran! | balut |
| peddler-clearing | Tapos na an uran. Bakal na! | selling trades only |
| peddler-heat-tired | Hay, kainit! Bakal na, suki! | selling trades only |
| peddler-hover-1 | Bakal na kamo, suki! | selling trades only |
| peddler-hover-2 | Madya digdi, suki! | all goods |
| peddler-leaving | Puli na ako. | all goods |

On 2026-12-25 the eight plain calls of each of the seven goods became three, with the calls of the others as their other wordings (`also`). No word was added, changed or dropped. That took the catalog from 800 to 765 entries. Calls of about the same length went together, so a bubble stays about as long as before. The table above keeps the calls as they were added.

## On the river during the fluvial procession (2026-12-24)

Five short utterances, all composed and simulated, that answer a visitor's click or are heard now and then (`conditions.festive`). The words are those of lines above (saimo, salamat, madagos, kita); native-speaker review has not occurred.

| ID | Bikol | Context |
| --- | --- | --- |
| river-candle-for-you | Para saimo, Ina. | river-candle: a candle is set on the water |
| river-candle-for-you (`also`) | Salamat, Ina. | river-candle |
| paddlers-stroke | Hoy! Hoy! | paddlers: a call without words that keeps the stroke |
| paddlers-onward | Madagos kita! | paddlers |
| paddlers-viva | Viva! | paddlers: they answer the barge |

## New Year (2026-12-24)

Six one-speaker lines for the season's bubbles (`conditions.festive`). Their order matters: the first on `midnight` is the count, the second the greeting, the third for a table after midnight; the first on `new-year` is good at any hour, the others are for the dark. All are composed and simulated. No published Bikol New Year greeting was found, so `new-year-greeting` joins maugma (attested in the pack) to the common Bagong Taon. Native-speaker review has not occurred.

| ID | Bikol | Context |
| --- | --- | --- |
| midnight-count | Tulo! Duwa! Saro! | the last seconds |
| new-year-greeting | Maogmang Bagong Taon! | midnight, and any hour of the season |
| midnight-meal | Media noche na! Makakan na kita! | the table, in the hour after midnight |
| new-year-horns | Torotooot! Torotooot! | after dark |
| new-year-rockets | Hilinga an kwitis! | after dark |
| new-year-rockets (`also`) | Magayon an langit! | after dark |

## Procession and Mass lines

Two more sourced event cheers: `cheer-ina-nin-kabikolan` ("Ina nin Kabikolan!", the title of the tercentenary hymn) for the procession, and `cheer-kaheraki-kami` ("Kagurangnan, kaheraki kami.", the Kyrie of the Bikol Mass) for the open-air Masses. The words and their English are the source's; the Tagalog is ours. Who says them, and when, is simulated. Native-speaker review has not occurred.

## Parade, fiesta days, Christmas and Undas (2026-12-24)

Lines for bubbles at events and in the seasons (`conditions.occasions`, `conditions.festive`). Who says them, and when, is simulated. Native-speaker review has not occurred. `cheer-amen` of the Mass is said at the graves too.

| ID | Bikol | English | Heard for |
| --- | --- | --- | --- |
| cheer-pugay-kamay | Pugay 'may! | Hand salute! | salute |
| cheer-yaon-mga-estudyante | Yaon na an mga estudyante! | Here come the students! | parade |
| cheer-magayon-bandera | Magayon an mga bandera! | What lovely flags! | parade |
| cheer-yaon-mga-estudyante (`also`) | Dios mabalos, mga estudyante! | Thank you, students! | parade |
| cheer-fiesta-maogma | Maogmang fiesta! | Happy fiesta! | fiesta |
| cheer-fiesta-maogma (`also`) | Maogma an Naga ngunyan! | Naga is happy today! | fiesta |
| cheer-fiesta-banderitas (`also`) | Magayon! Saro pa! | Beautiful! One more! | fiesta |
| cheer-fiesta-banderitas | Hilinga an mga banderitas! | Look at all the flags! | fiesta |
| cheer-carnival-saro-pa | Saro pa! Saro pa! | Again! Again! | carnival |
| cheer-carnival-hilinga | Hilinga ako! | Look at me! | carnival |
| cheer-carnival-sakay | Madya, lunad na kita! | Come on, let's ride! | carnival |
| cheer-carnival-saro-pa (`also`) | Maogma digdi! | It's fun here! | carnival |
| undas-pray-for-you | Namimibi kami para saimo. | We are praying for you. | undas |
| undas-this-candle | Ini an kandila para saimo. | This candle is for you. | undas |
| undas-this-candle (`also`) | Salamat sa gabos. | Thank you for everything. | undas |

The Christmas greetings are from Omniglot; the phrases with magayon and na are built from Epstein's *Standard Bikol* (1967). Their order in the catalog matters: the first line for `carols` is the call at the gate, the second the thanks; the first for `dawn-mass` is a churchgoer's, the second a vendor's.

| ID | Bikol | English | Heard for |
| --- | --- | --- | --- |
| cheer-namamasko | Namamasko po! | We've come caroling! | carols |
| cheer-babait-ninyo | Thank you, thank you, ang babait ninyo! | Thank you, thank you, you are so kind! | carols |
| cheer-maogmang-pasko | Maogmang Pasko! | Merry Christmas! | carols, christmas, noche-buena |
| cheer-babait-ninyo (`also`) | Dios mabalos! Maogmang Pasko! | Thank you! Merry Christmas! | carols |
| cheer-pasko-bagong-taon | Maogmang Pasko asin Mauswag na Bagong Taon! | Merry Christmas and a prosperous New Year! | christmas |
| cheer-magayon-parol | Magayon an parol! | What a lovely star lantern! | christmas |
| cheer-magayon-parol (`also`) | Magayon an mga ilaw! | The lights are lovely! | christmas |
| cheer-simbang-gabi | Marhay na aga! Simbang Gabi na. | Good morning! It's time for the dawn Mass. | dawn-mass |
| cheer-bibingka-mainit | Bibingka! Mainit pa! | Rice cakes! Still hot! | dawn-mass |
| cheer-noche-buena (`also`) | Maogmang Pasko saindo gabos! | Merry Christmas to you all! | noche-buena |
| cheer-noche-buena | Noche Buena na! | It's time for the Christmas Eve feast! | noche-buena |
| cheer-pastores-a-belen | Pastores a Belen! | Shepherds, to Bethlehem! | pastoras |
| cheer-magayon-pastoras | Magayon an mga pastoras! | What lovely pastoras! | pastoras |

## Rain and storm at events (2026-12-24)

Six one-speaker lines for people at any event or season while it rains (`conditions.festive`: `rain`, `gale`). The words were read on the dictionary's own pages (Mintz, 1971); the lines are composed and simulated, and **no native speaker has checked them**.

| ID | Bikol | Context |
| --- | --- | --- |
| rain-begins | Nag-uuran na! | rain |
| rain-umbrella | Payong! Payong! | rain |
| rain-umbrella (`also`) | Magsirong kita! | rain |
| rain-begins (`also`) | Basa na kita! | rain |
| rain-onward | Dagos sana, dawa nag-uuran! | rain |
| gale-wind | Makusog an duros! | gale |

## Other wordings for events and seasons (2026-12-24)

The lines above that are heard at events and in the seasons got 69 other wordings (`also`), so that a crowd doesn't call out one line over and over. They are put together from words that were in the catalog already, in the same patterns ("Kagayon kan …", "Hilinga an …", "… saindo gabos"). The one new word is "kaogma" (what fun), formed like "kagayon" and "kakusog" from OGMA. The cries that name somebody holy keep their one wording, except those for Ina. All are simulated, and no native speaker has reviewed them.

## More to say (2026-12-24)

The owner asked for bubbles that are "more dynamic, natural, and random", with more variants "so it will not look like repeating". The catalog went from 131 to 420 entries, and existing scenes got other wordings (`also`), which makes 1388 lines in all. A new file, [mood-words.json](mood-words.json), holds 785 short words and sounds that go with the emoji.

- All of it is original and fictional. It was written against the notes above and then checked in a second pass for Central Bikol as spoken in Naga, for the owner's corrections, for the English and Tagalog, and for tone. Doubtful words were replaced instead of kept.
- Each wording of a turn has to fit every wording of the turns around it, because they are combined at random.
- Everyday English and Spanish loans are intentional, as people mix them in the street. Tagalog ones are not: see the next section.
- **No native speaker has reviewed any of it.** That review is still open, and is now larger.

## Tagalog words taken out (2026-12-24)

The owner saw "Sobra na ining traffic!" and asked for a recheck: "Some of them are tagalog unless the translation is just the same." So a Bikol line has no Tagalog word when Bikol has its own, even where the Tagalog one is heard in Naga. All 2173 lines were read again word by word, and 204 changed. `src/bikol-words.test.ts` keeps the common ones out.

| Tagalog | Now | Note |
| --- | --- | --- |
| muna | nguna | "Halat nguna!" |
| sobra, sobrang | labi, abaanang | "Labi na ining traffic!", "Abaanang init!"; "ekstra" for a spare thing |
| masyado, talaga | gayo, nanggad | "Totoo?" as a question |
| una, mauna | enot, maenot | |
| sakay, pagsakay, sasakyan | lunad, paglunad, lunadan | |
| bili | bakal | |
| po | tabi, or nothing | |
| pag, pagkatapos, paano | kun, dangan, pano | |
| mamaya | atyan | "sa urhi" is later on, not today |
| tao, itlog, sili, almusal | tawo, sugok, lada, pamahaw | |
| harang, kasya, gulong | ulang, igo, goma | |
| biro, multo, mabait, litrato | suba, kalag, maboot, ritrato | |
| ayos, astig, sulit | kagayon, marhay, dai nasayang | |
| ba, aba, naku, sa wakas | daw or man, uy, Dios ko, hay salamat | |

- Words that both languages have stay: salamat, kumusta, tubig, gutom, init, tapos, naman (again), kaya, sige, gusto, sayang, tama, ingat and others. Most were looked up in Mintz's dictionary; the rest are the checkers' own knowledge.
- Least certain, and first to ask a Naga speaker about: "lunadan" for a ride one waits for, "labi" for too much change, "suba" for a joke, "nanggad" in "Ika nanggad!", "kalag" for a ghost, "silyab" for a twinkle, and "tabi" everywhere that people may say "po".

## Longer talks, answers, times, routes and characters (2026-12-24)

The owner chose six improvements: longer talks, people who answer each other, lines that know the time, jeepneys that call their route, personalities, and more places to talk about. 230 entries were added (64 talks of four to six lines, 66 lines for an hour, weekday, month or season, 52 about markets, churches, schools and the river, 48 for one kind of character) and 66 sets of short words (31 answers to a mood, 18 for a character, 17 for the ends of a route). The place names that every jeepney and bus could call before are now only called on their own route.

- All of it is original and fictional, and was checked by a second reader against the rules above. That reader changed 74 lines and could look up about half of the doubtful words in Mintz's dictionary.
- The lines about Ina, prayers and the graves are the first to show to a Naga speaker: "pamibi" and "bantayan mo tabi" are not confirmed.
- Also not confirmed: "uring" (charcoal), "maasgad" (salty), "natok" (coconut milk), "gamgam" (bird), "orog na" (especially), "tig-init" (hot season), "inulakitan" (caught it from you), "tukdoan" (teach), "ipapabakal" (will sell), "tinubigan" (watered).
- "Daa" is what others say, "daw" is only for wondering or for asking gently.
- The market lines are said from 05:00 to 18:00, an assumption. School lines leave out December, April and May, because the simulation has no school calendar.

## Fog, streetlights, headlights and hard rain (2026-12-24)

Two new moods got words: `foggy` (10 lines for people, 9 for drivers) and `lit`, for whoever sees a streetlight come on (10 lines, and 2 for children). Three entries talk about the lamps: `chat-time-lamps-on`, `chat-time-lamps-who` and `chat-time-lamps-home`. They are only said from 18:00 to 18:30 in September to March, when it is dark enough by then for every lamp to be on.

On 2026-12-25 `dazzled` was added, for whoever gets headlights in their eyes (8 lines, and 2 for children), and 8 lines for drivers under a roof who can hardly see in a downpour (`rained`; motorcycles and bicycles had their own).

On 2026-12-25 `bigscreen` was added, for whoever looks up at an LED screen that was clicked, or that plays a tune (8 lines, and 2 for children). "Garo sinehan" (like a movie house) and the loans "sale", "ads", "video" and "TV" are the ones to ask a Naga speaker about.

- All of it is original and fictional. **No native speaker has reviewed it.**
- There is no conversation about fog, because no condition says that there is any.
- "Fog" is a loan: we could not confirm a Bikol word. "Dampog" and "alopoop" are the ones to ask a Naga speaker about.
- Also not confirmed: "mahibog/kahibog" (thick) said of fog, "panganuron" (cloud), "maliwanag" (bright), "Distansya, boss!", "nagbubukas kan mga ilaw" (turns on the lights), "Kaliwanag!" (so bright), "anino" (shadow) and "Kusogan mo" said to a wiper. The word for being dazzled ("silaw"?) is left out, as we could not confirm it.

## The low sun (2026-12-24)

Six entries (four utterances, two exchanges) and three sets of short words for people who notice the sun going down or coming up. All of it is original and fictional, in very simple sentences. A line whose words could not be looked up was left out.

- Looked up in copies of the Bikol Central entries of Wiktionary, as the site itself could not be opened. New to the catalog: "pagsulnop" (setting, explained there as "An pagsulnop kan saldang/aldaw"), "pagsirang" (the rising of the sun, its opposite) and "bulawan" (gold, the metal and the colour). In it before: "saldang" (the sun, marked as the Naga word; "aldaw" is the sun elsewhere, and only the day here), "langit" (sky) and "magayon" (beautiful).
- "Sinarom" (dusk) was left out, because Wiktionary calls it literary.
- The frames were in the catalog already: "Kagayon kan …!", "Garo …", "Hilinga …", "Yaon na an …", "Paaram", "sa aga", "giraray", "Halat", "saro pang …", "ritrato".
- Least certain, and first to ask a Naga speaker about: "Garo bulawan!" for the colour of the sky or the river, "Kagayon kan pagsulnop!" without "kan saldang", "Yaon na an saldang!" for "here comes the sun", and "Sa aga giraray!" as a goodbye to the sun.
- **No native speaker has reviewed these lines either.**

## Water in the streets (2026-12-24)

Three weather scenes for when it rains hard and water runs down the streets: `weather-heavy-river` ("Garo salog an dalan!", the street is like a river), `weather-heavy-where` ("Sain daw maduman an tubig?" / "Sa salog!") and `weather-heavy-cross` ("Madagos na kita?" / "Dai pa, garo salog pa an dalan!"). They are said by people who shelter, like the other lines for heavy rain. Whoever stands in the water has the words for `rained` that were there already, such as "An sapatos ko!".

- All of it is original and fictional, and uses only words that the catalog has already. No word for a current or a gutter is among them, so the lines do without.
- **No native speaker has checked these lines.** First to ask about: whether "maduman" (will go there) is said of water as well as of people, and "Garo salog" for a street.

## Kinds of rain (2026-12-24)

Four weather scenes, 14 wordings in all, for a drizzle (`weather-drizzle-only`, `weather-drizzle-more`) and for rain while the sun shines (`weather-sun-rain`, `weather-sun-rain-tikbalang`).

- TAGITI, a light rain or drizzle, and NAGTATAGITI, it is drizzling, follow [Mintz's *Bikol Dictionary*](https://manifold.uhpress.hawaii.edu/projects/bikol-dictionary). The sentences are composed.
- The dictionary has no word for rain in sunshine, so the lines say it: SALDANG, sun, and URAN, rain.
- "May tikbalang na ikinakasal!" puts into Bikol a saying told across the Philippines, "Kapag umuulan habang umaaraw, may ikinakasal na tikbalang" ([Panahon TV](https://panahon.tv/beta/v2/web/?p=16287)). No Bikol version was found, so it must not be called a Bicol belief.
- Two more scenes, 6 wordings, for rain that strong wind drives in under the roof (`weather-blown-in`, `weather-blown-umbrella`), said by people who shelter. They use only words that the catalog has already.
- They still need a native speaker's review like the rest.

## Clouds on Isarog (2026-12-24)

18 entries (`weather-clouds-*`, 9 utterances and 9 exchanges) speak of the clouds that gather on Mount Isarog, for whoever is on its slopes, and four sets of short words go with them: people who look up at the clouds, people inside one, who are cold, an answer to those, and a cloud that is clicked. They are original and fictional, and were put together from words that the catalog already had, apart from those below. No native speaker has seen them.

- "panganuron" is a cloud up there and "dampog" the fog around you or on the road. [Wiktionary](https://en.wiktionary.org/wiki/dampog) gives dampog as fog or mist in Naga, and as a cloud only farther south. "ambon" and "dagom" were left out: in Tagalog the first is a drizzle, and the second is also a needle.
- The older `chat-volcano-shy` says "Puro panganoron!". Both spellings are attested: the Bikol Bible has "mga panganoron" ([Genesis 9:13, Marahay na Bareta Biblia](https://www.bible.com/bible/890/GEN.9.13.BPV)), and Wiktionary panganuron. So neither is an error, but the catalog now has both.
- To ask a Naga speaker:
  - which spelling to use throughout, "panganuron" or "panganoron";
  - whether it is an everyday word, or whether people just say "ulap";
  - "an Isarog", "kan Isarog": whether the mountain's name takes the article like this;
  - "Klaro an Isarog" for a clear view of it, and "nagluwas na" for its coming out of the clouds;
  - "Kadakula kan panganuron!" (such big clouds), "Garo sa ref!" (like in a fridge) and "garo yelo" (like ice);
  - "Luway-luway man!" from a cloud that is blown away, for "easy there!".
- The sounds of a cloud ("Pufff!", "Fuuuu...", "Swiiish...", "Hwuuuu...", "Pup! Pup!") are made up. "Bako akong aso!" is a pun that only works in Bikol: aso is smoke there, and a dog in Tagalog.
- "Madampog", "mauran" and "naghahali" were considered and not used, as their forms could not be confirmed.
- Lines about seeing the mountain are only said from 06:00 to 18:00 (`weather: daylight`). That it is out again or that few clouds are left is only said from 05:00 to 10:00, because the clouds also thin out from the late afternoon on, when half of the slopes are still in them. That the fog is gone is said from 08:45 to 10:00, when the map's own has burnt off in every month.

## Rain on Isarog (2026-12-24)

18 entries (`weather-mountain-rain-*`, 10 utterances and 8 exchanges) speak of rain on Mount Isarog that raises the river in the city: nine anywhere in it, nine beside a river. Three sets of short words go with them: people who look at the river while it stands high, an answer to those, and a cloud that rains. They are original and fictional. No native speaker has seen them.

- They are kept light: laundry, chickens, a boat and a river like chocolate. Naga has had real floods, so nothing here speaks of danger or loss, and nothing jokes about them. "Baha" (flood) is not used.
- All words were in the catalog already, but for "naglalangkaw", for water that rises, as in ["mantang naglalangkaw an baha"](https://www.jw.org/bcl/librarya/magasin/wp20130901/ilinigtas-si-noe-saka-an-saiyang-pamilya/), and "magbanwit" (to fish), from "nagbanwit" and "nagbabanwit".
- To ask a Naga speaker:
  - "naglalangkaw" and "halangkaw" of a river, or whether people rather say that it is "dakula";
  - "nagluluya" of a river that goes down. It is said of rain here. "Maghubas" is the word for water that recedes in the text above, but [a dictionary](https://kaikki.org/dictionary/All%20languages%20combined/meaning/h/hu/hubas.html) gives hubas for Tabaco, Legazpi and Sorsogon only, so it was left out;
  - "bukid" for the mountain, where a Tagalog speaker hears a field;
  - "Nagkakarigos an Isarog!" (Isarog is taking a bath) and "Bagong karigos an Isarog!" (fresh from its bath);
  - "Naabtan kan uran an Isarog", with the rain as what catches it;
  - "kapot nin marhay" of a boat that is tied up. No word for tying was found that is certainly Naga's: "higot" is only given as tight;
  - "Kataid" to call a neighbor;
  - "Kadakula kan salog!", as with "Kadakula kan panganuron!" above;
  - "Uran iyan hali sa Isarog" for rain that came down from there.
- "Plip! Plop! Plup!" from a cloud that rains is made up.
- What the mountain or the color of the river has to be seen for is only said from 06:00 to 18:00 and out of the rain (`weather: daylight`). Short words know no hours: "Garo tsokolate!" can also come up at night, under the streetlights.
- What is said of a river that goes down is only said once it is most of the way there; until then people still call it high.

## Muddy rivers and Malabsay Falls (2026-12-24)

Two more entries go with the rain on Isarog, for people beside a brown river: `weather-mountain-rain-river-still-brown` and `weather-mountain-rain-river-soil`. Four sets of short words are the water's own: Malabsay Falls when they trickle, splash and roar, and a muddy river that is clicked. They are original and fictional. No native speaker has seen them.

- The falls ask people to stay back while they roar, as the park does on rainy days. Nothing speaks of an accident, and "baha" (flood) is not used.
- To ask a Naga speaker:
  - "maklaro giraray" for water that will clear up again;
  - "Daga iyan" for the soil in the water;
  - "Dikit na sana an tubig ko..." from falls that have little left;
  - "Kalipot an tubig ko!" and "Makusog na an tubig ko!", as with "Kalipot digdi!" and "Makusog an uran" above;
  - "Harayo nguna, ha!" to tell people to keep away for now.
- "SHAAAAA!", "Bruuushhh!", "Swiiish...", "Plip... plop..." and "Blub... blub..." are made up.

## Street works and trains (2026-12-24)

Ten one-speaker lines, one for each moment that has any (`conditions.works`), each with three to five other wordings (`also`). All are original compositions from attested words, not quotations, and **no native speaker has checked them**. The dictionary entries (Mintz, 1971) were read on their own Manifold pages, which each line links to.

| ID | Bikol | Said by |
| --- | --- | --- |
| works-truck-here | Yaon na an trak! | a neighbor who hurries out with a bag |
| works-bag-taken | Dios mabalos tabi! | the collector who takes it |
| works-flag-stop | Halat nguna tabi! | a flagger whose sign turns to stop |
| works-flag-go | Sige tabi, dagos na! | a flagger whose sign turns to go |
| works-nearly-done | Kadikit na sana! | a road crew while the roller runs |
| works-more-cement | Semento pa! | whoever pours concrete |
| works-wet-cement | Basa pa an semento! | a crew at concrete that was just poured |
| works-checkpoint | Marhay na banggi tabi! | an officer at a checkpoint, to a driver |
| works-train-coming | Yaon na an tren! | whoever waits for the train |
| works-train-passing | Mag-ingat kamo! | a grown-up, to the people on it |

- `trak` is only in a travel phrasebook; the 1971 dictionary has the English word. No text from Naga about its garbage trucks was found.
- The owner wants no Tagalog word in a Bikol line when Bikol has its own, even one that is heard in Naga. So it is `nguna` and not `muna` (the dictionary has HALÁT MÚ'NA for "wait a minute", and NGU'NÁ as the same as MÚ'NA), and `tabi` or nothing, not `po`. `Halat` keeps to the owner's Halaton spelling family.
- The lines at wet concrete and at a checkpoint (2026-12-26) are the catalog's "Basa pa an dalan" and "Marhay na banggi tabi!" again; `checkpoint` is said in English, as the news from Naga has it.
- `Kadikit na sana` is the least certain: DIKÍT (little) and SANÁ (only) are attested, and `kadikit pa sana` is in the catalog already, but whether a crew would say it of its work is a guess. The English says "Just a little left!", not "Almost done!".
- The other wordings use words that are in the catalog already, but for `basura` and `paghalat` ("Salamat sa paghalat!", from `halat`). What is shouted across the street ends in `!!`, which shows larger.
- Left out for want of a source: "Bye-bye!" (`Babay` was found in Tagalog and Cebuano texts only, and `Paaram` is a formal farewell), so those who wave say take care, and children only wave. "Careful!" would have been the same verb once more. For these there are emoji.

## Lines for a storm (2026-12-24)

Eight one-speaker utterances, each with other wordings (`also`). They belong to scenes (`heave`, `rescue`, `power`, `flood`, `waves`, `torrent`) that ask for them, so nobody ever says one of them in passing. All are original, fictional simulated speech with English and Tagalog. Native-speaker review has not occurred.

| ID | Bikol | English | Who says it |
| --- | --- | --- | --- |
| heave-push | Saro, duwa, tulod! | One, two, push! | one of those who push a stalled car |
| heave-pull | Saro, duwa, guyod! | One, two, pull! | those who drag a fallen branch off the street |
| rescue-call | Digdi! Tabang! | Over here! Help! | whoever waits at the curb for the rescue boat |
| rescue-thanks | Dios mabalos saindo gabos! | Thank you, all of you! | the last who get off it, to its crew |
| power-back | May ilaw na! | The light is back! | one person near the lamp when the power returns, and two houses of each block as its light is back |
| waves-slow | Luway-luway sana! | Slowly, slowly! | somebody beside a flooded street, as a vehicle's waves slap against the walls |
| torrent-back | Dai magharani sa tubig!! | Stay away from the water!! | whoever is too close to a creek or a river in flood, to the others, as they back away (2026-12-25) |
| flood-wade | Baha na naman! | Flooded again! | whoever wades through a flooded street |

Each word was looked up in Mintz's 1971 dictionary: SARO (one), DUWA (two), TULOD (to push something), GUYOD (to drag), DIGDI (here), TABANG (to help), MABALOS (thank you), MAY (there is) and ILAW (light, lamp, bulb). NA (now) had been checked for the clearing lines. Omniglot's Bikol phrases give "Tabang!" for "Help!". The Bikol phrasebook of Sygic Travel, a copy of Wikivoyage's, gives "Dyos mábalos" for "Thank you" and "saindo gabos" for "to you all"; the two are put together here, since the collector of the garbage round says the shorter one. Stress marks are omitted, as everywhere in the catalog.

- The other wordings use words that are in the catalog already: `sige pa`, `kadikit pa`, `halat`, `nanggad`, `ingat kamo`, `kuryente`. What is called to the boat ends in `!!`, which shows larger.
- `torrent-back` and its other wordings are made of words in other lines of the catalog: `Dai nguna magharani sa tubig, ha!`, `kakusog kan uran`, `bako nang halangkaw an tubig`, `mag-agi`, `harayo`, `ingat kamo`. "Sulog" (current) was left out, since no dictionary could be opened to check it.
- What is said in a flooded street uses only words that are in the catalog already (`salog`, `dalan`, `nawara`, `tsinelas`, `basa`, `tubig`, and `baha` from `magbaha`). "Hararom" (deep) was left out, since no dictionary could be opened to check it. "Dai man lugod magbaha." (hope it doesn't flood) is no longer said while streets are under water (`dry`).
- The later wordings of `power-back` and all of `waves-slow` are made of words in other lines of the catalog: `luway`, `laog`, `tubig`, `harong`, `basa`, `digdi`, `gabos`, `marhay`, `turog`, `ngunyan`. Here `sana` is Bikol for "only", as in "luway sana".
- "Butong" was considered for "pull" and dropped: Mintz has it for pulling something out, as a card from a deck. GUYOD is the word for a heavy thing that is dragged along; the Austronesian Comparative Dictionary glosses Bikol mag-guyod "to drag, to pull (as a sled)".
- "May kuryente na!" would do for the power as well. Mintz has only the spelling KORIENTE, for electric current, so the line stays with "ilaw", which he has for a lamp and its light.
- Counting off to a bare root (tulod, guyod) follows how such calls work in Tagalog ("Isa, dalawa, tulak!"). No source attests it for Bikol; it is the first thing to ask a native speaker about.

## Lines at a dead traffic light (2026-12-24)

Two one-speaker utterances for the traffic enforcer who steps in where a brownout has put the lights out, each with five or six other wordings (`also`), and 12 short words for drivers (`mood-words.json`): eight for one near a light that has just gone out (`confused`) and four for one who is waved on (`thumbs`). The enforcer's belong to a scene (`junction`) that asks for them, so nobody ever says one in passing. All are original, fictional simulated speech with English and Tagalog. **No native speaker has checked them.**

| ID | Bikol | English | Said by |
| --- | --- | --- | --- |
| junction-stop | Pundo nguna tabi! | Stop for now, please! | an enforcer who stops a street |
| junction-go | Sige, abante! | Okay, forward! | the same one, who waves a street on |
| power-back | May ilaw na! | The light is back! | the same one, when the lights are back; the line is the storm's, with its other wordings |
| (`confused`) | Siisay an enot? | Who goes first? | a driver near a light that has just gone out |
| (`thumbs`) | Dios mabalos, boss! | Thank you, boss! | a driver whom the enforcer has waved on |

The entries were read on their own Manifold pages of Mintz's 1971 dictionary, which each line links to: PUNDÓ (to stop, to halt), HALÁT (to wait for), BALYÓ (across, on the other side), DA'Í with MAG- (don't), ABÁNTE (to drive forward), SÍGE NA and SÍGE PA (go on, keep on doing it), DÁGOS (to proceed with), SARÓ'-SARÓ' (to take turns, to go one at a time), LÚWAY-LÚWAY (slowly, carefully), SÍ'ISAY (who), MÁYO' (none), RA'ÓT (damaged). "Kamo naman!" follows his "Iká na man", "now it's your turn". Pages were read through a tool that shortens them, so quote him from the page, not from the notes.

- Least certain, and first to ask a Naga speaker about: "Sa balyo naman tabi!" for the other street's turn, "Kadikit na halat sana tabi!" and "saro-saro" for cars in a row.
- "Para!" is what he has for telling a driver to stop, but it is what a passenger calls out, so the enforcer says "pundo".
- "Traffic light" and "enforcer" are the English words. [Bombo Radyo Naga](https://naga.bomboradyo.com/pagpapakarhay-sa-mga-traffic-lights-sa-naga-city-padagos-na-pigtututukan-kan-pso-naga/) writes "traffic lights" and "traffic enforcers" in a Bikol text of 2024-09-28.
- "Parong" (to put out a light) also means a smell, so nobody says that the light is "parong".
- The words of a confused driver go by the mood alone. They fit because only a light that goes out confuses a driver. They say "no lights" and never "brownout", since five clicks break a light too.
- A driver also gives a thumbs-up in an overtaking, to thank for it or to let it be. The four lines are worded for both, though a thank-you from the one who was passed is a little odd.
- What the enforcer calls out loud ends in `!!`.

## Lines at a house fire (2026-12-24)

Two one-speaker utterances, with three and six other wordings (`also`). They belong to the scene `fire`, which asks for them, one for each `conditions.act`, so nobody says one of them in passing. Once the fire is out a neighbor thanks the crew with `rescue-thanks`, whose wordings fit whoever has helped. All are fictional simulated speech with English and Tagalog. **No native speaker has reviewed them.**

| ID | Bikol | English | Who says it |
| --- | --- | --- | --- |
| fire-call | Igwang sulo! Tabang!! | Fire! Help!! | the neighbor who sees it first |
| fire-water | Tubig pa! | More water! | one of those who carry buckets, or a firefighter at the hose |

**Which word for fire.** Bikol has two, and the call takes *sulo*:

- [Omniglot's Bikol phrases](https://www.omniglot.com/language/phrases/bikol.htm) give "Igwang sulô!" and "Igwang kasulô!" for "Fire!", and "Tabang!" for "Help!".
- A Naga station tags its report of a house that burned on November 25, 2026 "Sulo sa Barangay San Felipi Naga City", and the page's address has "pagresponde-kan-kasulo" ([Bombo Radyo Naga, November 30, 2026](https://naga.bomboradyo.com/sulo-sa-barangay-san-felipi-naga-city-kawsa-kan-nawalat-na-niluluto-narrow-road-saro-sa-problema-kan-bfp-sa-pagresponde-kan-kasulo/)). The text itself is in Tagalog.
- The Bikol phrasebook of Sygic Travel gives *sulô* and *kasulô* for a conflagration, and *kalayo* for fire.
- Mintz (1971) has SULÓ' for to burn something, and with MA- to burn or catch fire. KALÁYO is his general word for fire, and also one of three for to catch fire.

As far as these go, *sulo* is a house that burns, and *kalayo* the fire itself.

The other words were looked up in Mintz too (all pages here were read through a tool that sums them up, not letter by letter): TÚBIG (water), TÁBANG (to help), DIGDÍ (here) and PA (more). Bikol and Tagalog share *tubig*, and "Tubig pa!" is the same in both. *Sunog*, *tulong* and *dito* are Tagalog and stand only in the Tagalog lines. Stress marks are omitted, as everywhere in the catalog.

To ask a native speaker about:

- Whether people in Naga shout "Igwang sulo!", "Sulo!" alone, or "Kasulo!".
- The other wordings are put together from the same words, and from "sige" and "kadikit pa", which the catalog has elsewhere.
- "Dali!" was left out: Mintz has DALÍ' with MA- for "quickly", but nothing shows it shouted alone.

## A road accident (2026-12-24)

Nine one-speaker lines, one for each moment of it (`conditions.works`), each with two or three other wordings (`also`). The officer who directs the traffic says the lines of a flagger, `works-flag-stop` and `works-flag-go`. Three of the nine are phrases that a source prints whole; the others are put together from words that are in one. None quotes a real person, and **no native speaker has checked them**.

| ID | Bikol | English | Said by | How sure |
| --- | --- | --- | --- | --- |
| accident-bumped | Raot an bumper ko! | My bumper is damaged! | a driver, just after the bump | fairly sure: a sentence of Mintz's with another noun |
| accident-sorry | Pasensya na tabi. | I'm sorry. | the driver who bumped the other | sure: printed whole (Omniglot) |
| accident-unhurt | Mayo man nin nalugadan! | Nobody is hurt! | a driver, to the police | fairly sure: `mayo`, `man` and `nin` are attested, the form `nalugadan` was not seen in print |
| accident-call-police | Umapod ka nin pulis! | Call the police! | a neighbor who looks on | sure: printed whole (Omniglot) |
| accident-police-here | Yaon na an pulis! | The police are here! | a neighbor who looks on | fairly sure: built as "Yaon na an trak!", which nobody has checked either |
| accident-queued | Grabe an traffic! | The traffic is terrible! | a driver in the queue | sure: printed whole (Mintz) |
| accident-detour | Maagi na sana ako sa ibang tinampo. | I'll just take another street. | a driver in the queue who turns into a side street, or back | fairly sure: each word is attested (ÁGI, to pass by or through; IBÁ, the other) |
| accident-towing | Luway... luway... tama na! | Easy... easy... that's it! | the driver of the tow truck, while the car goes up | fairly sure: each word is attested |
| accident-road-open | Bukas na an tinampo! | The road is open again! | an officer, once it is all cleared | fairly sure: each word is attested |

The dictionary is Mintz's (1971), which says of itself that it follows the Bikol of Naga City. Its entries were read on the Manifold pages that each line links to, through a tool that relays short quotes, so the accents may differ a little from print.

- "Raot an bumper ko!" is Mintz's "Ra'ót an aúto ko" (he translates: something's wrong with my car) with the English `bumper` for the car. "Ayko! An bumper ko!" (Ouch! My bumper!) was dropped: `aykó` was found only in the 1971 dictionary and may sound old, `aráy` beside it is what Tagalog says too, and "ouch" sounds as if somebody were hurt.
- `Nalugadan` is the first to ask a Naga speaker about. It is the regular past of a form that Mintz gives (LÚGAD with MA-+-AN, to get wounded or injured). `Nakulgan`, from KULÓG (to be hurt), would be the other choice, and was not seen in print either.
- "Umapod ka nin pulis!" was chosen over "Apodon ta an pulis!" because it is printed as it stands. Omniglot also has it with `ki` for `nin`.
- `Pulis` is Omniglot's spelling; Mintz has `polís`. He spells `trápik`; the catalog has it in English, `traffic`.
- The other wordings use words that are in the catalog already: `hala`, `Dios ko`, `lunadan`, `hay salamat`, `haloy`, `sa enot`, `guyod`, `ulang`, `dagos`, `habo ko`. `Load` is prepaid phone credit, as everybody says.
- `Bukas` is "open" here. In Tagalog it is also "tomorrow", with another stress, but not in Bikol, where that is `sa aga`.
- `Tinampo` and not `dalan`: Mintz has TINAMPÓ for a road or a street, and calls DÁLAN a path or a trail.
- `Luway` and not "dahan-dahan", `Mayo` and not "wala", `tabi` and not "po": the owner wants no Tagalog word where Bikol has its own.
- Left out: "Okey ka sana?" (Are you all right?), as no source has the question, and a warning about broken glass, as SALMÍNG is also a mirror or eyeglasses. No Bikol word for a tow truck was found, so no line names it; GUYOD, to drag, is the nearest verb.

## Wet streets after the rain (2026-12-25)

Nine scenes, 30 wordings in all, for the minutes in which the streets dry (`weather: "after-rain"`): the slippery road, the cool air and the smell of the soil, trees that go on dripping, a road that steams in the sun, a wet seat, birds that are out again, lights in the wet road at night, and a child who jumps in a puddle.

- All of it is original and fictional. "Espeho" (mirror) is used for a road that shines, because "salming" can also mean glasses or a window pane. "Nag-aaso" (it smokes) stands for steam.
- **No native speaker has checked these lines.** First to ask about: "nag-aaso" for steam, "maglukso" (jump), "irarom kan kahoy" (under the tree), and "gamgam" (bird), which was already in doubt.

## Home for the evening, and winged termites (2026-12-24)

Four sets of short words, 22 lines: `home` for whoever comes home in the evening, `bedtime` for a home that puts out its last light, `lightsout` for a home that puts its lights out because of the insects at a lamp, and `swarmed` for those in the street under it. All of it is original and fictional, checked word by word against Mintz's dictionary and Epstein's grammar, and **not** by a native speaker.

- **No Bikol word for the winged termite was found.** Gamu-gamo is Tagalog, so the Bikol lines say "layog-layog", which Mintz has as "flying insects". This is the first thing to ask a Naga speaker about here.
- "Paronga an ilaw!" is a command by Epstein's rule (-A without a pronoun, -ON with "mo"), from "parong", to put out a light. It is composed, not attested. "Parong" is also a smell, so "ilaw" always goes with it. "Gadanon an ilaw" is left out: Mintz has "gadan" only as to kill.
- Also not confirmed: "tig-uran" (rainy season) and "pamanggihan" (supper).

## Storm drains (2026-12-25)

Two one-speaker utterances with their other wordings, ten in all, for the storm drains along the curbs. Each belongs to a scene that asks for it, so nobody says it in passing.

| ID | Bikol | English | Who says it |
| --- | --- | --- | --- |
| drain-clogged | Puro dahon! | Nothing but leaves! | whoever comes by where water stands over a clogged drain |
| drain-cleared | Hay salamat, nag-aagi na an tubig! | At last, the water's moving! | whoever is near as its leaves come out |

- All of it is original and fictional, and uses words that are in the catalog already. No word for a drain or a gutter was found in a source, so the lines speak of leaves and water only. `nakakaagi` and `makakaagi` are formed from `agi` as `nakaagi` is.
- **No native speaker has checked these lines.** First to ask about: "nag-aagi" for water that runs off, and "Halion ta" for "let's take them away".

## By the river at night, in the wind and in the rain (2026-12-25)

Six entries for whoever is at the river: two about the lights in the water (from 18:30 to 05:00), three about the bamboo (in a breeze, in a strong wind, and somebody it scares at night) and one from a shelter about the rain on the water.

- All of it is original and fictional. It keeps to words that the catalog already had, but for "kawayan" (bamboo). No Naga speaker has read it.
- The bamboo lines are said at any river bank, also where the map has no clump close by.

## The tide in the river (2026-12-25)

Two more wordings for whoever is at the river, now that the tide turns it on the map.

| ID | Bikol | English |
| --- | --- | --- |
| look-river-where-water-goes | Taob daw ngunyan, o hunas? | Is it high tide now, or low? |
| talk-river-boat-dream | An mga baroto, garo naghahalat nin taob. | The boats look like they're waiting for high tide. |

- Both are original and fictional, and are true at any hour. New to the pack are "taob" (high tide) and "hunas" (low tide), both on Wiktionary as Bikol Central; the Tagalog lines use what people say. No word for a current was found in a source we trust, so no line names one.
- The river has five short words of its own as it turns round in view, either way: "Sain na ako maduman?", "Mabalik nguna ako!", "Pabalik-balik sana ako!", "Inaapod ako kan bulan!" (the moon is calling me) and "U-turn nguna!". They are made of words that the catalog has already.
- **No native speaker has checked any of this.** Least certain: "naghahalat nin taob" and "Pabalik-balik sana ako!".

## Cold mornings and nights (2026-12-24)

The amihan brings a mood of its own, cold: 7 short lines for people, 3 for motorcycle and bicycle drivers, and 3 answers to someone who is cold. The talk about a cold night is now said from November to February, not only in November and December. All of it is original and fictional. "Malipot" (cold), "duros" (wind) and "tamong" (blanket) are Bikol; "jacket" is what people say. Not confirmed with a Naga speaker: "Kalipot!" and "Magsulot ka nin jacket."

## New leaves, amihan and habagat (2026-12-25)

People under a tree notice its new leaves: 6 short lines and 3 answers. Three talks by the time of year: the trees that turn green again (May and June), the amihan of early mornings (November to February), and the habagat (July to September). All of it is original and fictional. "Dahon" (leaf), "kahoy" (tree), "lindong" (shade), "upaw" (bald) and "duros" (wind) are Bikol; "amihan", "habagat", "jacket" and "acacia" are what people say. Not confirmed with a Naga speaker: "Malindong na digdi.", "Nagdadahon na an mga kahoy." and "Kasiram kan duros!"

## Vendors and their tarps (2026-12-24)

Eleven short lines for vendors who pull a tarp over their stall in the rain (`tarp`) or fold it away (`cleared`) were added to [mood-words.json](mood-words.json). They are original and fictional and follow the rules above ("nguna", "bakal", "tinda"). "Trapal" is the same word in both languages. Nobody who speaks Naga's Bikol has read them. Least certain: "Kapot nin marhay" (hold on tight) and "Mayo na nin uran".

## Speed humps and the age of the asphalt (2026-12-25)

Four moods of drivers are new, with six sets of short words (20 lines). All are original and fictional, **no native speaker has checked them**, and every Bikol word in them was in this pack already but for `humps`.

| Mood | Said by | For example |
| --- | --- | --- |
| bumped | whoever went over a hump too fast | Ay, may humps palan! |
| slowly | a careful driver, before one | Luway-luway sana! |
| newroad | whoever drives on asphalt that was just laid | Kagayon kan tinampo! |
| badroad | whoever drives on asphalt that is cracked all over | Raot na an tinampo! |

- `humps` is the English word that road signs in the Philippines use. No Bikol word for one was looked up, so a Naga speaker should say what they call them.
- Least certain: `raot` (broken, used here of a lunadan and of a fan) said of a street, and "Haloy na ining raot!" for "this has been broken for ages".

## Potholes (2026-12-24)

Two moods are new: `soaked` for whoever a wheel splashes from a pothole, and `jolted` for whoever rides through a deep one. Nine sets of short words (34 lines) go with them. All are original and fictional, **no native speaker has checked them**, and every word in the Bikol lines was in this pack already, so none is new to look up.

| Mood | Said by | For example |
| --- | --- | --- |
| soaked | anybody who is splashed | Hoy, luway-luway man! |
| soaked | a grown-up, or a child | Bago pa man an bado ko! / Hihi! Saro pa! |
| jolted | any driver | Aray, an likod ko! |
| jolted | somebody on a jeepney or a bus | Luway-luway tabi, boss! |
| jolted | somebody on a motorcycle or in a tricycle | Kapot nin marhay! |
| sorry | the driver who did it, and one who had to fall back while overtaking | Ay, sori tabi! |
| laugh, curious | whoever sees somebody splashed | Haha, libreng karigos! / Uy, okey ka sana? |

- No line names the pothole or the splash. No source for a Bikol word for either was found: *labot* (a hole, marked as from Naga) and *lamaw* (a puddle) are on Wiktionary only, *luho* is marked as from Tabaco, Legazpi and Sorsogon, and *lubak* is Tagalog. A Naga speaker should say what a hole in the street is called here before a line uses it.
- Least certain: "garo ka sira" (you are like a fish) after "Garo na kitang mga sira!", which is in the pack, and "Bago pa man an bado ko!" for "and it is new, too".

## Dust and mud (2026-12-24)

Two moods are new for the dirt roads: `dusty` for whoever is behind a vehicle in the dry months, and `mired` where tires bring the mud onto the pavement. Eight sets of short words (25 lines) go with them. All are original and fictional, and **no native speaker has checked them**.

| Mood | Said by | For example |
| --- | --- | --- |
| dusty | anybody on foot | Kaalpog man digdi! |
| dusty | a grown-up, or a child | An labada ko, puro alpog! / Hihi, garo ako kalag! |
| dusty | whoever rides in the open | Kof! Dai ko mahiling! |
| mired | anybody on foot | Hala, an sapatos ko! |
| mired | a grown-up, or a child | Siisay an mahugas kaiyan? / Hihi, laboy! |
| mired | the driver | An goma ko, puro laboy! |

- New to the pack are `alpog` (dust) and `laboy` (mud), both in [Mintz's dictionary](https://manifold.uhpress.hawaii.edu/read/bikol-dictionary) as ALPÓG and LABÓY and on Wiktionary as Bikol Central. The Tagalog words are *alikabok* and *putik*.
- `Kaalpog` and `Kalaboy` ("so dusty", "so muddy") are formed as `Kakusog` and `Kahalaba` are, which the pack has. Neither was found written anywhere, so they are the least certain, with "Pirong nguna, may alpog!".

## The attendant at a gas station

One mood is new: `refuel`, for whoever comes out from under the roof of a gas station when a visitor taps it. It has four lines: "Full tank tabi?", "Pira tabi an ikakarga?" (how much shall I put in?), "Diesel o gasolina?" and "Salamat tabi, ingat!". All are original and fictional, and **no native speaker has checked them**. *Ikakarga* is from *karga* (load, fill), shared with Tagalog; the rest are words the pack has already.

## Gray days and a bright moon (2026-12-25)

Two moods are new: `gray`, for a dry day under a closed sky, and `moonlit`, for a night whose moon is so bright that things have a shadow. Four sets of short words (20 lines) go with them, one of each for whoever answers. All are original and fictional, and **no native speaker has checked them**.

| Mood | Said by | For example |
| --- | --- | --- |
| gray | anybody on foot | Hain an saldang? |
| gray, relaxed | whoever answers | Marhay ngani, dai mainit. |
| moonlit | anybody on foot | Kaliwanag kan bulan! |
| moonlit, love | whoever answers | Lakaw-lakaw nguna kita. |

- New to the pack is `Nagdadagom` (the sky is clouding over), from DÁGOM in [Mintz's dictionary](https://manifold.uhpress.hawaii.edu/read/bikol-dictionary), whose own example is an overcast sky. The Tagalog word is *kumukulimlim*.
- Least certain: `Mauran daw?` for "will it rain, I wonder?", and `Kaliwanag`, formed as `Kakusog` is.

## Golden fog and clouds that pour (2026-12-25)

Two entries (`weather-clouds-like-falls`, `weather-clouds-is-it-falls`, five wordings of a first line) are for people on Isarog's slopes while clouds spill over its ridge. One mood is new, `goldfog`, for fog that the first sun turns to gold, with two sets of short words (8 lines). All are original and fictional, and **no native speaker has checked them**.

| For | Said by | For example |
| --- | --- | --- |
| pouring clouds | anybody on the slopes | Garo busay an panganuron! / Busay iyan? — Dai, panganuron! |
| goldfog | anybody on foot | Garo bulawan an dampog! |
| goldfog, love | whoever answers | Atyan, mayo na iyan. |

- New to the pack is `busay` (waterfall), on [Wiktionary](https://en.wiktionary.org/wiki/busay) as Bikol Central. The Tagalog word is *talon*. `Bulawan` (gold, Tagalog *ginto*) is in the pack already.
- To ask a Naga speaker: whether people say `busay` in Naga or just "falls", as in Malabsay Falls.

## Life on the river (2026-12-26)

Four moods are new, each with one set of four short words (16 lines) for anybody by the river: `paddling` for a flock of ducks on it, `crossing` for carabaos that swim over, `clogged` for water hyacinths piled up at a bridge, and `purple` for hyacinths in flower. All are original and fictional, and **no native speaker has checked them**.

| Mood | For example |
| --- | --- |
| paddling | Saro-saro sana, luway-luway! |
| crossing | Hilinga, mga damulag sa salog! |
| clogged | Garo tinampo na an salog! |
| purple | Garo hardin an salog! |

- New to the pack is `damulag` (carabao), on [Wiktionary](https://en.wiktionary.org/wiki/damulag) as Bikol Central, of Naga. The Tagalog word is *kalabaw*.
- `Itik` (duck) could not be confirmed as a Bikol word, so the lines about ducks do without one. `Hardin` (garden) is taken over from Tagalog.
- To ask a Naga speaker: whether people say `damulag` or `karabaw`, and what they call water hyacinths.

## Crowds (2026-12-25)

Four original one-speaker calls with fifteen other wordings, for the crowds of `life.crowds`. They are cheers with `conditions.works`, so nobody else says them. **No native speaker has checked them.** With these the catalog has 774 of 800 entries. The drivers in line say what the `calling` mood of a tricycle has already ("Trike! Trike!").

| ID | Bikol | Said by |
| --- | --- | --- |
| crowd-got-off | Hay salamat, yaon na sa Naga! / Hain an mga tricycle? / Digdi kita maluwas! | whoever just got off the train |
| crowd-after-mass | Sain kita makakan? / Madya na, gutom na ako! / Yaon na kita gabos? | a family coming from church |
| crowd-under-cover | Digdi nguna kita! / Makusog pa an uran! / May lugar pa digdi! | somebody who waits for the rain to stop |
| crowd-next-ride | Ako na an sunod! / Haloy pa daw an tricycle? | somebody in line for a tricycle |
| crowd-haggles | Gurano na sana ini? / Igwa pang tawad, suki? / Kun duwa, gurano na sana? | a shopper at a market stall |
| crowd-bought | Nakatawad ako! / Presko pa an sira! / Kadakul ko nang binakal! | a shopper with a bag |

- Bikol's own words throughout: nguna (not muna), lunad (sakay), sain and hain (saan, nasaan), gabos (lahat), uran (ulan), makusog (malakas), digdi (dito). "Bag", "boss" and "tricycle" are loans.
- Least certain: "Digdi kita maluwas!" for "we go out this way", and "Lindong nguna" for "take cover": LINDÓNG is shade, also of a tree in the sun.

## An evening outside (2026-12-26)

Two original one-speaker calls with nine other wordings, for the streets of `life.nightlife`, as cheers with `conditions.works`. The owner confirmed "Kakan na kamo!" and "Abaanang aso!" on 2026-12-26. **No native speaker has checked the other nine.** With these the catalog has 745 of 800 entries (after the joining below).

| ID | Bikol | Said by |
| --- | --- | --- |
| night-at-table | Masiram an sisig digdi! / Saro pa, tabi! / Inom na kita! / Siisay an makanta? / Dai pa kita mapuli! / Kakan na kamo! / Halat, may maabot pa! | somebody at a table outside |
| night-grill | Madali na ini, tabi! / Mainit pa ini! / Pira an saindo? / Abaanang aso! | the cook at a grill |

- Bikol's own words throughout: masiram (masarap), saro (isa), mapuli (uuwi), kakan (kain), halat (teka), pira (ilan), abaanang (sobra), aso (usok). "Sisig" is the dish.
- Aso is smoke here, not the Tagalog dog.
- Left out, as no source for them could be opened: tagay (to pour drinks), dulok (to come near) and sugba (to grill).

## By the river in the evening (2026-12-26)

Two original one-speaker calls with two other wordings, for the streets of `life.stalls` with a `view`, as cheers with `conditions.works`. **No native speaker has checked them.** Every word was in the catalog already.

| ID | Bikol | Said by |
| --- | --- | --- |
| river-stroll | Presko an duros digdi! / Magpahingalo nguna kita digdi. | somebody who has stopped to look at the river |
| river-lights | Hilinga an mga ilaw sa salog! / Kagayon kan salog ngunyang banggi! | the same after dark |

## Golf (2026-12-26)

Moods `golf`, `holed` and `sliced` in `mood-words.json`, for the course in Carolina: sixteen short lines, said by players and by whoever drives a cart. **No native speaker has checked them.**

- Bikol's own words: harayo (not malayo), marhay (mabuti), tanos (tuwid), laog (pasok), lunad (sakay), sain and hain (saan, nasaan), kagayon (ganda), kahoy (tree). "Hole" is English, and `palo` and `bola` are loans.
- Least certain: `palo` for a golf stroke, "Laog!" for a ball in the cup, and "Orog kagayon!".

## At the landfill (2026-12-26)

Two original one-speaker calls with five other wordings, for the trucks at the landfill in San Isidro. They are cheers with `conditions.works`, so nobody else says them. **No native speaker has checked them.**

| ID | Bikol | Said by |
| --- | --- | --- |
| works-backing-up | Atras pa! / Sige, atras! / Hinay-hinay sana! / Hop, tama na!! | whoever waves a truck back to the garbage |
| works-emptied | Tapos na! Balik na kita! / Mayo nang laog! / Saro pang biyahe ngunyan! | its driver, once it is empty |

- `Atras`, `hop` and `biyahe` are loans that drivers use all over the country.
- To ask a Naga speaker: whether people say `hinay-hinay` or `luway-luway` to a driver.

## At the hot springs (2026-12-26)

Moods `soaking` and `icy` in `mood-words.json`, for whoever bathes at the hot springs in Panicuason: eleven short lines, for warm water and for cold. **No native speaker has checked them.**

- Bikol's own words: imbong and maimbong (warmth, warm; not init), lipot (lamig), hawak (katawan), pagal (pagod), nguna (muna), takig (nginig), hawas (ahon), alagad (pero), marhay and karahay (mabuti, sarap).
- Least certain: `aso kan tubig` for steam (`aso` is smoke), `mahawas` for getting out of a pool, and "karahay sa hawak".
- To ask a Naga speaker: whether hot spring water is `maimbong` or `mainit`.

## Where somebody builds (2026-12-26)

Two original one-speaker calls with four other wordings, for the dump trucks on the ground by Almeda Highway. They are cheers with `conditions.works`. The trucks there also use `works-backing-up` and `works-loaded`. **No native speaker has checked them.**

| ID | Bikol | Said by |
| --- | --- | --- |
| works-dusty | Kaalpog digdi! / Isara an bintana! / Alpog na naman! | its driver, on a dry day |
| works-muddy | Kalaboy! / Hinay-hinay, mahalnas! / Dai lugod mabara! | its driver, in the mud after rain |

- Bikol's own words: alpog (alikabok), laboy (putik), mahalnas (madulas).
- Least certain: "Dai lugod mabara!" for "I hope we don't get stuck", and `Kalaboy` for "so muddy".

## In the highway department's yard (2026-12-26)

Two original one-speaker calls with four other wordings, for the machines of the yard in Concepcion Grande. They are cheers with `conditions.works`, so nobody else says them. A truck that backs into its place there is called back with the landfill's `works-backing-up`. **No native speaker has checked them.**

| ID | Bikol | Said by |
| --- | --- | --- |
| works-loaded | Pano na! Larga na! / Sige, lakaw na! / Ingat sa dalan! | whoever has filled a truck with gravel |
| works-gravel-here | Uya na an graba! / Saen ini ibubugtak? / Dagdag na graba! | a driver who brings gravel to a crew |

- `Larga` and `graba` are loans that drivers and builders use all over the country.
- To ask a Naga speaker: whether a truck is told `lakaw na` or `lakat na`, and whether `ibubugtak` or `ibubutang` fits a load of gravel.

## The unfinished bypass and the power station (2026-12-26)

Two moods are new, each with one set of four short words (8 lines): `unopened` for people who walk, run or cycle on the closed Almeda-Mabolo Bypass Road, and `humming` for passers-by at the fence of the Naga Converter Station and for its technician. All are original and fictional, and **no native speaker has checked them**.

| Mood | Bikol | English |
| --- | --- | --- |
| unopened | Nuarin daw ini mabukasan? | When will this open? |
| unopened | Haloy na ini, dai pa tapos! | So long, and still not done! |
| unopened | Masiram magdalagan digdi! | It's nice to run here! |
| unopened | Mayong awto digdi! | No cars here! |
| humming | Nadadangog mo an ugong? | Do you hear the hum? |
| humming | Kuryente iyan, harayo! | That's power, keep away! |
| humming | Kusog kan ugong! | What a loud hum! |
| humming | Digdi hali an kuryente ta? | Does our power come from here? |

- New to the pack is `ugong` (hum, drone), the same word as in Tagalog.
- To ask a Naga speaker: whether `ugong` is what they would say, and `mabukasan` for a road that opens.

## The maze and the young forest (2026-12-26)

Three moods are new, each with one set of four short words (12 lines): `lost` and `found` for visitors of the maze in the Ecology Park, and `sapling` for whoever waters the trees on the old Balatas dump. All are original and fictional, and **no native speaker has checked them**.

| Mood | Bikol | English |
| --- | --- | --- |
| lost | Sain an agihan? | Which way now? |
| lost | Sarado man digdi! | It's closed here too! |
| lost | Nawawara na kita! | We're lost! |
| lost | Balik kita, sala ini! | Let's go back, this is wrong! |
| found | Uya na! Nakaabot na kita! | Here it is! We made it! |
| found | Nanggana kita! | We won! |
| found | Pano kita makakaluwas? | How do we get out? |
| found | Masiram palan digdi! | It's nice here! |
| sapling | Tubig para saindo, mga kahoy! | Water for you, trees! |
| sapling | Dakula na an mga kahoy! | The trees are big now! |
| sapling | Dati ining basurahan! | This used to be a dump! |
| sapling | Magdakula kamo tulos! | Grow up quickly! |

- To ask a Naga speaker: whether `nawawara` is what they would say of people who have lost their way, and `nanggana` for having won.

## Flag ceremonies and sports meets (2026-12-26)

Seven one-speaker cheers with their other wordings, for the topics of `festive/assembly.ts` and `festive/meet.ts`. **No native speaker has checked them.** With these the catalog has 785 of 800 entries. The anthem (Lupang Hinirang, 1938) and the pledge (Panatang Makabayan) are in Filipino, as they are said, and only their first words are given.

| ID | Said |
| --- | --- |
| cheer-flag-lineup | Pila na, mga aki! / Silensyo na, mapoon na. / Diretso an linya, ha? / Kulang pa kita nin saro. |
| cheer-flag-raising | ♪ Bayang magiliw… ♪ / ♪ Lupang hinirang… ♪ |
| cheer-flag-pledge | Ako ay Pilipino… / Buong katapatang nanunumpa… |
| cheer-flag-dismissed | Sa klase na kita! / Luway-luway, dai magdalagan! / Enot kami! / Hala, may quiz palan! |
| cheer-meet | Dalagan! Dalagan! / Kaya mo iyan! / Sige pa! Dai magpundo! / Sa samuya iyan! / Makusog an samuyang team! |
| cheer-meet-start | Sa linya na kamo! / Saro… duwa… dalagan! |
| cheer-meet-finish | Nanggana kami! / Enot kami! Enot! / Champion kita! |

## School tracks (2026-12-26)

Four more one-speaker cheers, for the topics of `festive/practice.ts`: people who jog, a class, and a game of football. **No native speaker has checked them.** With these the catalog had 789 of 800 entries.

| ID | Said |
| --- | --- |
| cheer-track-jog | Maray na aga! / Saro pang lap! / Presko an duros! / Dai pa ako pagal! |
| cheer-track-class | Saro, duwa, tulo, apat! / Luway-luway sana! / Dalagan na, sarong lap sana! |
| cheer-track-game | Digdi mo ipasa! / Sakuya an bola! / Bantayan an goal! |
| cheer-track-goal | Goal! / Laog an bola! / Saro pa! Saro pa! |

- "Lap", "goal", "pasa" and "bola" are loans, as in the lines about golf and races.
- Least certain: "Dalagan na, sarong lap sana!" for "run now, just one lap".

## Climbers on Mount Isarog (2026-12-26)

Five more one-speaker cheers, for the topics of `festive/climb.ts`: at the camp, woken in a tent, on the trail in the dark and by day, and at the top. **No native speaker has checked them.**

| ID | Said |
| --- | --- |
| cheer-climb-camp | Malipot digdi sa itaas! / Kape nguna bago magturog. / Hilinga an mga bitoon! / Amay pa kita mabuhat. |
| cheer-climb-asleep | Hmm? Banggi pa… / Magturog ka na… / An ilaw mo, tabi! |
| cheer-climb-dark | Luway-luway sana, madiklom. / Sunod sana sa guide. / An ilaw mo sa dalan! / Pahingalo nguna! |
| cheer-climb-trail | Harayo pa? / Dikit na sana! / Pahingalo nguna! / Kagayon kan kadlagan! |
| cheer-climb-top | Yaon na kita sa itaas! / Hilinga an saldang! / Dai nasayang an pagal! / Abot-hiling an Naga! |

- "Guide" is a loan, as hikers say it.
- Least certain: "bitoon" for star, "Amay pa kita mabuhat." for "we get up early", and "Abot-hiling an Naga!" for "one can see Naga from here".

## Fewer entries, the same lines (2026-12-26)

The catalog was nearly full, so 69 one-line entries became 23, with every wording kept: 23 for someone who is clicked are now `noticed-1` to `noticed-5`, and the 46 of six kinds of character are three each (`chat-joker-1` to `-3`, and so on for `shy`, `grumbler`, `chatty`, `sleepyhead` and `singer`). The entries of a group had the same conditions, and the app goes through all wordings before it says one again, so nothing is said more often than before. 57 of 800 entries are free. More can be joined the same way: one-line entries with the same `profile` and `conditions`, up to seven wordings in one.

## The new road at Pacol and M.T. Villanueva Avenue (2026-12-26)

Two moods are new, each with one set of four short words (8 lines): `pouring` for the crew that lays concrete on the new road between Pacol and Cararayan, and `rebuilding` for neighbors who watch the works on M.T. Villanueva Avenue. All are original and fictional, and **no native speaker has checked them**.

| Mood | Bikol | English |
| --- | --- | --- |
| pouring | Dahan-dahan sa pagbubo! | Easy with the pouring! |
| pouring | Dumog pa an semento! | The cement is still wet! |
| pouring | Dai kamo maglakaw digdi! | Don't walk here! |
| pouring | Pantayon ta ini! | Let's make this level! |
| rebuilding | Nuarin daw ini matatapos? | When will this be finished? |
| rebuilding | Kadakul na kable! | So many cables! |
| rebuilding | Hararom an kinutkot ninda! | They dug it deep! |
| rebuilding | Magayon na an lakawan! | The sidewalk is pretty now! |

- To ask a Naga speaker: whether `pagbubo` is said of concrete, and `kinutkot` of a trench that a machine digs.

## Lights in the road to Panicuason (2026-12-26)

One new mood, `guided`, with four short words: drivers on the road to Panicuason say them at night in thick fog or a downpour, where solar lights in the road show them the way. All are original and fictional, and **no native speaker has checked them**.

| Mood | Bikol | English |
| --- | --- | --- |
| guided | Sunod sana sa ilaw! | Just follow the lights! |
| guided | Marhay ta may ilaw! | Good thing there are lights! |
| guided | Hiling ko na an tinampo. | I can see the road now. |
| guided | Garo mga bitoon sa dalan! | Like stars on the road! |
