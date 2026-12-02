# Lecture 10 evidence

## Experiments

Use a new ID for each independent trial. Keep the same ID when inspecting or
retrying the same logical request. Save the full JSON beside these notes.

Rå JSON-output står nederst under "Rå output", i kørselsrækkefølge og uredigeret.
Startstatus: mongo1 PRIMARY, mongo2 og mongo3 SECONDARY.
Forudsigelserne er skrevet før kommandoerne blev kørt.

| Member state | Action | Operation ID | Read/write settings | Prediction | Actual result / saved output |
| --- | --- | --- | --- | --- | --- |
| Trin 1: mongo1 P, mongo2 S, mongo3 S | write | BASE-MAJ | w:majority, wtimeout 2000 | Majority kræver 2 af 3 members at bekræfte | Acknowledged, n:1, 81 ms. Som forudsagt. Outputtet viser ikke selv hvor mange members der bekræftede. |
| Trin 1: samme | write | BASE-ONE | w:1, wtimeout 2000 | w:1 kræver 1 member (primary) | Acknowledged, n:1, 72 ms. Som forudsagt. |
| Trin 1: samme | read | BASE-MAJ | primary, local | (ingen forudsigelse) | Present, dokumentet med alle fire felter, 63 ms. |
| Trin 1: samme | read | BASE-MAJ | secondary, local | (ingen forudsigelse) | Present, samme dokument, 67 ms. |
| Trin 2: primary stoppet, ingen ny primary endnu | read | BASE-MAJ | secondary, local | Read lykkes | Present, 71 ms. Som forudsagt. |
| Trin 2: samme øjeblik | write | FAILOVER-01 | w:majority | Write fejler | Forudsigelsen holdt ikke. Acknowledged, 324 ms, electionId endte på ...02 og term t:2. Stop af mongo1 tog 3,6 s (10:37:49.971 til 10:37:53.555). mongo2 var allerede primary, da write startede 10:37:54.868. |
| Trin 2: ny primary valgt | write | FAILOVER-02 | w:majority | (ingen forudsigelse) | Acknowledged, 75 ms. Status via mongo2 (10:37:55): mongo1 "(not reachable/healthy)" health 0, mongo2 PRIMARY, mongo3 SECONDARY. Rolleskift: mongo1 PRIMARY til nede, mongo2 SECONDARY til PRIMARY. |
| Trin 3: to members oppe, ny primary | write | ACK-ALL | w:3, wtimeout 2000 | Timeout (writeConcernError) | Som forudsagt. UnknownWriteOutcome, kode 64 WriteConcernFailed, "waiting for replication timed out", wtimeout true, n:1, 2074 ms, exit 1. Svaret har både n:1 og writeConcernError. |
| Trin 3: samme | read | ACK-ALL | primary, local | Dokumentet findes | Som forudsagt. Present, alle fire felter, 60 ms. Timeouten var altså ikke bevis for at intet blev gemt. Efter mongo1 blev startet igen viste status mongo2 PRIMARY, mongo1 og mongo3 SECONDARY. |
| Trin 4: kun én member oppe, ingen primary | read | BASE-MAJ | primary, local | Fejler | Som forudsagt. UnknownReadFailure, "getaddrinfo EAI_AGAIN mongo1", code null, 3056 ms, exit 1. Fejlen er et DNS-opslag på det stoppede mongo1, ikke en besked om manglende primary. |
| Trin 4: samme | read | BASE-MAJ | secondary, local | Lykkes | Som forudsagt. Present, dokumentet med alle fire felter, 67 ms. Den overlevende mongo2 var SECONDARY og svarede med local read concern. |
| Trin 4: samme | write | NO-MAJ-ONE | w:1 | Fejler | Som forudsagt. UnknownWriteOutcome, "getaddrinfo EAI_AGAIN mongo1", 3054 ms, exit 1. Intet svar fra serveren, ingen writeConcernError. Ukendt om noget blev gemt, før verify. |
| Trin 4: samme | write | NO-MAJ-MAJ | w:majority | Fejler | Som forudsagt. UnknownWriteOutcome, samme fejl, 3055 ms, exit 1. |
| Trin 4: samme, uforandret verifier (TODO) | verify | BASE-MAJ | primary, majority read concern | Ingen egen forudsigelse. README siger UnknownReadFailure og exit 1 | UnknownReadFailure, "getaddrinfo EAI_AGAIN mongo1", 3049 ms, exit 1. Som README siger. Læsningen mislykkedes, så resultatet er ukendt og ikke "ikke fundet". Efter bash run.sh up viste status mongo2 PRIMARY, mongo1 og mongo3 SECONDARY. |
| Trin 6: mongo2 P, mongo1 S, mongo3 S | write | RECOVERED-01 | w:majority | (ingen forudsigelse) | Acknowledged, exit 0. electionId ...03 og term t:3, altså endnu et valg efter gendannelsen. |
| Trin 6: samme | verify | ACK-ALL | primary, majority read concern | PresentMatches | PresentMatches. Som forudsagt. |
| Trin 6: samme | verify | NEVER-SENT | primary, majority read concern | AbsentAtVerification | AbsentAtVerification. Som forudsagt. |
| Trin 6: samme | verify | NO-MAJ-ONE, NO-MAJ-MAJ | primary, majority read concern | Begge AbsentAtVerification | Begge AbsentAtVerification. Som forudsagt. |
| Trin 6: samme | verify | BASE-MAJ, BASE-ONE, FAILOVER-01, FAILOVER-02, RECOVERED-01 | primary, majority read concern | (ingen forudsigelse) | Alle fem PresentMatches. |

## Read-only verification

Alle verify-kørsler er læst fra primary med majority read concern, efter
gendannelse. Verify uden primary (UnknownReadFailure) står i trin 4.

| Operation ID | Earlier write outcome | Verification result | What this establishes / leaves uncertain |
| --- | --- | --- | --- |
| BASE-MAJ | Acknowledged (w:majority) | PresentMatches | Dokumentet er majority-committed med de forventede felter. |
| BASE-ONE | Acknowledged (w:1) | PresentMatches | Primary bekræftede kun selv, men dokumentet overlevede failover og er nu majority-committed. Det garanterede w:1 ikke på forhånd. |
| FAILOVER-01 | Acknowledged (w:majority, efter valg) | PresentMatches | Gemt på den nye primary og bekræftet af majoriteten. |
| FAILOVER-02 | Acknowledged (w:majority) | PresentMatches | Som FAILOVER-01. |
| ACK-ALL | UnknownWriteOutcome (kode 64, WriteConcernFailed, wtimeout) | PresentMatches | Writen blev gemt, selvom w:3 ikke kunne opfyldes. Timeouten sagde kun at tre bekræftelser ikke nåede frem. |
| NO-MAJ-ONE | UnknownWriteOutcome (getaddrinfo EAI_AGAIN mongo1) | AbsentAtVerification | Intet gemt på dette tidspunkt. Det følger ikke af fejlen, kun af denne læsning. Den viser ikke at ID'et aldrig kan dukke op senere. |
| NO-MAJ-MAJ | UnknownWriteOutcome (samme fejl) | AbsentAtVerification | Som NO-MAJ-ONE. |
| RECOVERED-01 | Acknowledged (w:majority) | PresentMatches | Skrivning efter gendannelse virker. |
| NEVER-SENT | Ingen write sendt (kontrol) | AbsentAtVerification | Bekræfter at verify ikke opfinder dokumenter. |

**ACK-ALL mod NEVER-SENT.** Begge har en fejl eller ingen write, men ACK-ALL findes og NEVER-SENT
findes ikke. Fra klientens side så ACK-ALL og NO-MAJ-ONE ens ud (UnknownWriteOutcome, exit 1).
Kun verify skilte dem ad.

**Hvordan fejl og gemt notice begge kan være rigtige.** Fejlen gælder den ønskede
bekræftelse (tre members), ikke selve indsættelsen. Primary indsatte dokumentet
(n:1 i svaret) og ventede så på den tredje bekræftelse. Kun to members kørte, så den kom ikke inden for 2000 ms.
Dokumentet blev ikke rullet tilbage. Fejlen er sand om bekræftelsen og noticen er sand
om lagringen.

## Application policy

| Operation | Freshness/consistency needed | During an outage | What the user sees | After recovery | Reason / evidence |
| --- | --- | --- | --- | --- | --- |
| Journey search | Må være lidt forældet. Svartid vigtigere end friskhed. | Læs fra en secondary (secondary read, local). Virker uden primary. Ingen skrivning. | Resultater med en markering "kan være få sekunder gamle". Aflysninger vises, når de er replikeret. | Ingen handling. Læsninger går tilbage til normal. | Trin 4: read BASE-MAJ secondary lykkedes (67 ms), mens read primary fejlede efter 3056 ms. Men en secondary kan ligge bagud, så vi må ikke bruge den til at bekræfte noget. |
| Ticket purchase | Skal være autoritativ og eksakt. Skrivning med w:majority og læsning fra primary. | Ingen ny booking uden primary. Afvis straks efter timeout (ca. 3 s i labben). Genbrug samme request-ID ved forsøg igen. | "Vi kan ikke gennemføre købet lige nu, prøv igen om lidt." Ikke "betaling fejlede". Intet vises som bekræftet. | Kør verify på request-ID'et før nyt forsøg. PresentMatches: færdig. AbsentAtVerification: forsøg igen med samme ID. UnknownReadFailure: vent og verificér igen. | Trin 3: ACK-ALL gav fejl (kode 64) men dokumentet fandtes og var majority-committed. Fejlen betyder ikke at intet blev gemt, så retry med nyt ID kunne give dobbelt gemning. Trin 4: NO-MAJ-ONE og NO-MAJ-MAJ var Absent, men det gælder kun ved denne læsning. |
| Reporting | Konsistent snapshot, kan være forsinket. Majority read concern. | Pause eller vis seneste færdige rapport med tidsstempel. Ingen halve tal fra en secondary. | "Data er opdateret kl. HH:MM. Nyeste ændringer kan mangle." | Kør rapporten igen mod primary med majority read concern, når der er en primary. | Trin 4: verify uden primary gav UnknownReadFailure og ikke "ikke fundet". En rapport må ikke tolke den fejl som 0 rækker. |

## AI second opinion

- Prompt and model: Prompt sendt til en ny Claude-subagent (general-purpose, samme
  modelfamilie som denne session, ingen adgang til resten af samtalen). Prompten:

  > Svar kun ud fra teksten nedenfor. Brug ingen værktøjer, læs ingen filer og kør ingen kommandoer. Svar på dansk, kort, uden tankestreger.
  >
  > Kontekst: Jeg har en MongoDB 8.0 replica set med tre members (en primary, to secondaries). Hver "write" indsætter dokumentet { _id: ID, tripId: 'T102', status: 'Cancelled', sourceVersion: 2 } i en collection. Klienten har retryWrites=false. En separat verifier læser ID'et fra primary med majority read concern og kalder min funktion KUN efter en vellykket læsning. En mislykket læsning bliver til UnknownReadFailure uden for min funktion.
  >
  > Min funktion:
  >
  > function compareChange(actual, expected) {
  >   if (actual === null) return 'AbsentAtVerification';
  >   if (actual._id !== expected._id) return 'PresentConflicts';
  >   for (const field of ['tripId', 'status', 'sourceVersion']) {
  >     if (actual[field] !== expected[field]) return 'PresentConflicts';
  >   }
  >   return 'PresentMatches';
  > }
  >
  > Observation 1: write ACK-ALL med w:3 og wtimeout 2000, mens kun to members kørte. Output (forkortet): outcome "UnknownWriteOutcome", error code 64, codeName "WriteConcernFailed", message "waiting for replication timed out", wtimeout true, n:1, durationMs 2074, exit 1.
  >
  > Observation 2: read ACK-ALL fra primary med local read concern, umiddelbart efter. Output: actual {"_id":"ACK-ALL","tripId":"T102","status":"Cancelled","sourceVersion":2}, outcome "Present".
  >
  > Min fortolkning: En write concern timeout er ikke bevis for at intet blev gemt. Dokumentet blev gemt på primary, men tre bekræftelser kunne ikke opnås. Absence ved en senere verifikation beviser heller ikke at en timeout-write aldrig kan dukke op senere.
  >
  > Opgave: Foreslå ÉT manglende check eller ÉN udfordring til min fortolkning eller min funktion. Vær konkret: hvad skal testes, hvilket input eller hvilken kommando, hvad forventer du at se, og hvorfor det ændrer noget. Giv ikke en liste med flere forslag.

- AI-svar (ordret): "Udfordring: din Observation 2 læser med local read concern, men din verifier bruger majority. Din konklusion 'dokumentet blev gemt' og din fortolkning om at timeout-writes kan dukke op senere hviler derfor på et læsenivå, som verifieren aldrig bruger. Et local-read på primary viser også data, der kan blive rullet tilbage. Check der mangler: Kør præcis samme scenarie igen (to af tre members kørende, w:3, wtimeout 2000), men denne gang to reads af samme ID direkte efter hinanden fra primary: 1) local 2) majority. Kør derefter rs.status() og tjek optimes.readConcernMajorityOpTime og lastCommittedOpTime. Forventning: Med to af tre members oppe er der stadig majoritet (2 af 3), så write'en bliver majority-committed på trods af w:3-timeout. Begge reads skulle derfor returnere dokumentet, og din verifier vil se PresentMatches. Hvis majority-reading derimod giver null, vil verifieren give AbsentAtVerification, selvom local viste dokumentet. Hvorfor det ændrer noget: Timeout-write er ikke ét udfald, men to forskellige tilstande: (a) majority-committed og dermed durable, eller (b) kun på primary og kan rulles tilbage ved failover. Kun majority-read afgør, om AbsentAtVerification senere kan betyde rullet tilbage eller endnu ikke replikeret. Din funktion kan heller ikke se forskel, fordi den kun får actual, ikke read concern eller optime, så du bør også logge dem sammen med resultatet."
- Suggested claim or experiment: Læs ACK-ALL med majority read concern fra primary, mens kun to af tre members kører. Jeg prøver den del der kan køres med den leverede kode: stop én secondary og kør bash run.sh verify ACK-ALL. Jeg kører ikke rs.status() og ikke et separat scenarie med nyt w:3, fordi runner.js ikke må ændres og ACK-ALL allerede findes.
- My prediction: PresentMatches, skrevet før kørslen.
- Actual output: Med mongo1 stoppet (mongo2 PRIMARY, mongo3 SECONDARY) gav bash run.sh verify ACK-ALL
  PresentMatches, exit 0, majority read concern, 67 ms. Som forudsagt. Dokumentet er altså
  majority-committed med to members, så ACK-ALL var tilfældet (a) i AI-svaret, ikke kun gemt på primary.
  Kørt: kun majority-læsningen. Ikke kørt: local-læsning samtidig, rs.status() og nyt w:3 i samme scenarie.
- Decision and remaining uncertainty: Jeg beholder compareChange uændret, men gemmer read
  concern og tidspunkt sammen med hvert verify-resultat. Verify-outputtet indeholder allerede
  readConcern, startedAt og finishedAt, så ingen kodeændring er nødvendig. Rest-usikkerhed: jeg
  har ikke sammenlignet local og majority i samme scenarie og ikke set rs.status() optimes. Et
  AbsentAtVerification senere kan stadig ikke skelne "rullet tilbage" fra "endnu ikke replikeret".

## Noter til trin 1 og 4

**To ens reads (BASE-MAJ fra primary og secondary).** Begge returnerede det samme
dokument. Det etablerer at dokumentet var replikeret til mindst én secondary på
læsetidspunktet. Det viser ikke, at secondaries altid er opdaterede. Læsningerne
er to enkeltobservationer, og begge brugte local read concern.

**Kan en secondary ligge bagud en anden gang?** Ja. Replikering er asynkron, så en
secondary kan være bagud lige efter en write, under belastning eller efter en
genstart. Jeg har ikke fremprovokeret en stale read. I trin 1 var secondary ikke bagud.

**Kan w hjælpe, før klienten har fundet en skrivbar primary?** Nej. NO-MAJ-ONE
(w:1) og NO-MAJ-MAJ (majority) fejlede ens: samme fejl "getaddrinfo EAI_AGAIN
mongo1" efter omkring 3050 ms, og ingen writeConcernError. w bliver først
evalueret af en primary, efter den har udført insert. Fejlen kom ved valg af
server, før en write concern kunne nå frem.

**Afvigelser mellem opgave og README, og praktiske forhold.**
- README foreslår at gemme output i docs/*.json. Opgaven tillader kun ændringer i
  verify.js og evidence.md, så output står i denne fil.
- README siger at matchende, konflikt- og fraværende verifikation er "successful
  observations", men runner.js sætter exit 1 ved PresentConflicts.
- På Windows Git Bash omskrev MSYS stien /lab/... i bash run.sh up. Jeg kørte med
  MSYS_NO_PATHCONV=1. Filerne er ikke ændret.
- Fejlteksten i trin 4 er et DNS-opslag på det stoppede mongo1, ikke "no primary".
  Det skyldes at containerens DNS-navn forsvinder, når den stoppes.
- Trin 2: FAILOVER-01 lykkedes, fordi valget var færdigt, mens docker compose stop
  tog ca. 3,6 s. Jeg kørte ikke en hurtigere kill for at få en fejl.

## Rå output

### Trin 1

```
### bash run.sh write BASE-MAJ majority
{"action":"write","operationId":"BASE-MAJ","startedAt":"2026-11-12T10:37:30.556Z","readPreference":"primary","readConcern":null,"writeConcern":{"w":"majority","wtimeout":2000},"retryWrites":false,"retryReads":false,"result":{"n":1,"electionId":{"$oid":"7fffffff0000000000000001"},"opTime":{"ts":{"$timestamp":{"t":1794479850,"i":2}},"t":1},"ok":1,"$clusterTime":{"clusterTime":{"$timestamp":{"t":1794479850,"i":2}},"signature":{"hash":{"$binary":{"base64":"AAAAAAAAAAAAAAAAAAAAAAAAAAA=","subType":"00"}},"keyId":0}},"operationTime":{"$timestamp":{"t":1794479850,"i":2}}},"outcome":"Acknowledged","finishedAt":"2026-11-12T10:37:30.637Z","durationMs":81}
exit=0
### bash run.sh write BASE-ONE 1
{"action":"write","operationId":"BASE-ONE","startedAt":"2026-11-12T10:37:31.303Z","readPreference":"primary","readConcern":null,"writeConcern":{"w":1,"wtimeout":2000},"retryWrites":false,"retryReads":false,"result":{"n":1,"electionId":{"$oid":"7fffffff0000000000000001"},"opTime":{"ts":{"$timestamp":{"t":1794479851,"i":1}},"t":1},"ok":1,"$clusterTime":{"clusterTime":{"$timestamp":{"t":1794479851,"i":1}},"signature":{"hash":{"$binary":{"base64":"AAAAAAAAAAAAAAAAAAAAAAAAAAA=","subType":"00"}},"keyId":0}},"operationTime":{"$timestamp":{"t":1794479851,"i":1}}},"outcome":"Acknowledged","finishedAt":"2026-11-12T10:37:31.375Z","durationMs":72}
exit=0
### bash run.sh read BASE-MAJ primary
{"action":"read","operationId":"BASE-MAJ","startedAt":"2026-11-12T10:37:32.034Z","readPreference":"primary","readConcern":"local","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":{"_id":"BASE-MAJ","tripId":"T102","status":"Cancelled","sourceVersion":2},"outcome":"Present","finishedAt":"2026-11-12T10:37:32.097Z","durationMs":63}
exit=0
### bash run.sh read BASE-MAJ secondary
{"action":"read","operationId":"BASE-MAJ","startedAt":"2026-11-12T10:37:32.708Z","readPreference":"secondary","readConcern":"local","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":{"_id":"BASE-MAJ","tripId":"T102","status":"Cancelled","sourceVersion":2},"outcome":"Present","finishedAt":"2026-11-12T10:37:32.775Z","durationMs":67}
exit=0
```

### Trin 2 (primary mongo1 stoppet)

```
### docker compose stop mongo1
2026-11-12T10:37:49.971Z
 Container mobility-lecture10-mongo1-1 Stopping 
 Container mobility-lecture10-mongo1-1 Stopped 
stopped at
2026-11-12T10:37:53.555Z
### bash run.sh read BASE-MAJ secondary
{"action":"read","operationId":"BASE-MAJ","startedAt":"2026-11-12T10:37:54.171Z","readPreference":"secondary","readConcern":"local","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":{"_id":"BASE-MAJ","tripId":"T102","status":"Cancelled","sourceVersion":2},"outcome":"Present","finishedAt":"2026-11-12T10:37:54.242Z","durationMs":71}
exit=0
### bash run.sh write FAILOVER-01 majority
{"action":"write","operationId":"FAILOVER-01","startedAt":"2026-11-12T10:37:54.868Z","readPreference":"primary","readConcern":null,"writeConcern":{"w":"majority","wtimeout":2000},"retryWrites":false,"retryReads":false,"result":{"n":1,"electionId":{"$oid":"7fffffff0000000000000002"},"opTime":{"ts":{"$timestamp":{"t":1794479874,"i":1}},"t":2},"ok":1,"$clusterTime":{"clusterTime":{"$timestamp":{"t":1794479874,"i":1}},"signature":{"hash":{"$binary":{"base64":"AAAAAAAAAAAAAAAAAAAAAAAAAAA=","subType":"00"}},"keyId":0}},"operationTime":{"$timestamp":{"t":1794479874,"i":1}}},"outcome":"Acknowledged","finishedAt":"2026-11-12T10:37:55.192Z","durationMs":324}
exit=0
### bash run.sh status mongo2
{"action":"status","operationId":null,"startedAt":"2026-11-12T10:37:55.837Z","readPreference":"nearest","readConcern":null,"writeConcern":null,"retryWrites":false,"retryReads":false,"contactedMember":"mongo2","outcome":"StatusRead","members":[{"name":"mongo1:27017","state":"(not reachable/healthy)","health":0,"self":false,"optimeDate":{"$date":"1970-01-01T00:00:00Z"}},{"name":"mongo2:27017","state":"PRIMARY","health":1,"self":true,"optimeDate":{"$date":"2026-11-12T10:37:54Z"}},{"name":"mongo3:27017","state":"SECONDARY","health":1,"self":false,"optimeDate":{"$date":"2026-11-12T10:37:50Z"}}],"finishedAt":"2026-11-12T10:37:55.905Z","durationMs":68}
exit=0
### bash run.sh write FAILOVER-02 majority
{"action":"write","operationId":"FAILOVER-02","startedAt":"2026-11-12T10:38:05.337Z","readPreference":"primary","readConcern":null,"writeConcern":{"w":"majority","wtimeout":2000},"retryWrites":false,"retryReads":false,"result":{"n":1,"electionId":{"$oid":"7fffffff0000000000000002"},"opTime":{"ts":{"$timestamp":{"t":1794479885,"i":1}},"t":2},"ok":1,"$clusterTime":{"clusterTime":{"$timestamp":{"t":1794479885,"i":1}},"signature":{"hash":{"$binary":{"base64":"AAAAAAAAAAAAAAAAAAAAAAAAAAA=","subType":"00"}},"keyId":0}},"operationTime":{"$timestamp":{"t":1794479885,"i":1}}},"outcome":"Acknowledged","finishedAt":"2026-11-12T10:38:05.412Z","durationMs":75}
exit=0
```

### Trin 3 (mongo1 stadig stoppet under write og read, derefter startet igen)

```
### bash run.sh write ACK-ALL 3
{"action":"write","operationId":"ACK-ALL","startedAt":"2026-11-12T10:38:18.351Z","readPreference":"primary","readConcern":null,"writeConcern":{"w":3,"wtimeout":2000},"retryWrites":false,"retryReads":false,"outcome":"UnknownWriteOutcome","error":{"code":64,"codeName":"WriteConcernFailed","message":"waiting for replication timed out","errorLabels":[],"response":{"code":64,"codeName":"WriteConcernFailed","errmsg":"waiting for replication timed out","errInfo":{"wtimeout":true,"writeConcern":{"w":3,"wtimeout":2000,"provenance":"clientSupplied"}},"n":1,"electionId":{"$oid":"7fffffff0000000000000002"},"opTime":{"ts":{"$timestamp":{"t":1794479898,"i":1}},"t":2},"writeConcernError":{"code":64,"codeName":"WriteConcernFailed","errmsg":"waiting for replication timed out","errInfo":{"wtimeout":true,"writeConcern":{"w":3,"wtimeout":2000,"provenance":"clientSupplied"}}},"ok":1,"$clusterTime":{"clusterTime":{"$timestamp":{"t":1794479898,"i":1}},"signature":{"hash":{"$binary":{"base64":"AAAAAAAAAAAAAAAAAAAAAAAAAAA=","subType":"00"}},"keyId":0}},"operationTime":{"$timestamp":{"t":1794479898,"i":1}}}},"finishedAt":"2026-11-12T10:38:20.425Z","durationMs":2074}
exit=1
### bash run.sh read ACK-ALL primary
{"action":"read","operationId":"ACK-ALL","startedAt":"2026-11-12T10:38:21.046Z","readPreference":"primary","readConcern":"local","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":{"_id":"ACK-ALL","tripId":"T102","status":"Cancelled","sourceVersion":2},"outcome":"Present","finishedAt":"2026-11-12T10:38:21.106Z","durationMs":60}
exit=0
### docker compose start mongo1, bash run.sh up, derefter status mongo2 (sidste af 6 forsøg, de andre viste samme roller)
{"action":"status","operationId":null,"startedAt":"2026-11-12T10:39:06.108Z","readPreference":"nearest","readConcern":null,"writeConcern":null,"retryWrites":false,"retryReads":false,"contactedMember":"mongo2","outcome":"StatusRead","members":[{"name":"mongo1:27017","state":"SECONDARY","health":1,"self":false,"optimeDate":{"$date":"2026-11-12T10:39:00Z"}},{"name":"mongo2:27017","state":"PRIMARY","health":1,"self":true,"optimeDate":{"$date":"2026-11-12T10:39:00Z"}},{"name":"mongo3:27017","state":"SECONDARY","health":1,"self":false,"optimeDate":{"$date":"2026-11-12T10:39:00Z"}}],"finishedAt":"2026-11-12T10:39:06.168Z","durationMs":60}
```

### Trin 4 (mongo1 og mongo3 stoppet, mongo2 overlevede)

```
### bash run.sh status (mongo1)
{"action":"status","operationId":null,"startedAt":"2026-11-12T10:39:28.290Z","readPreference":"nearest","readConcern":null,"writeConcern":null,"retryWrites":false,"retryReads":false,"contactedMember":"mongo1","outcome":"StatusRead","members":[{"name":"mongo1:27017","state":"SECONDARY","health":1,"self":true,"optimeDate":{"$date":"2026-11-12T10:39:20Z"}},{"name":"mongo2:27017","state":"PRIMARY","health":1,"self":false,"optimeDate":{"$date":"2026-11-12T10:39:20Z"}},{"name":"mongo3:27017","state":"SECONDARY","health":1,"self":false,"optimeDate":{"$date":"2026-11-12T10:39:20Z"}}],"finishedAt":"2026-11-12T10:39:28.351Z","durationMs":61}
### docker compose stop mongo1 mongo3 (mongo2 er PRIMARY og beholdes)
 Container mobility-lecture10-mongo3-1 Stopping 
 Container mobility-lecture10-mongo1-1 Stopping 
 Container mobility-lecture10-mongo3-1 Stopped 
 Container mobility-lecture10-mongo1-1 Stopped 
### bash run.sh status mongo2 (forsøg 1)
{"action":"status","operationId":null,"startedAt":"2026-11-12T10:39:32.910Z","readPreference":"nearest","readConcern":null,"writeConcern":null,"retryWrites":false,"retryReads":false,"contactedMember":"mongo2","outcome":"StatusRead","members":[{"name":"mongo1:27017","state":"(not reachable/healthy)","health":0,"self":false,"optimeDate":{"$date":"1970-01-01T00:00:00Z"}},{"name":"mongo2:27017","state":"PRIMARY","health":1,"self":true,"optimeDate":{"$date":"2026-11-12T10:39:30Z"}},{"name":"mongo3:27017","state":"(not reachable/healthy)","health":0,"self":false,"optimeDate":{"$date":"1970-01-01T00:00:00Z"}}],"finishedAt":"2026-11-12T10:39:32.974Z","durationMs":64}
### bash run.sh status mongo2 (forsøg 2)
{"action":"status","operationId":null,"startedAt":"2026-11-12T10:39:36.664Z","readPreference":"nearest","readConcern":null,"writeConcern":null,"retryWrites":false,"retryReads":false,"contactedMember":"mongo2","outcome":"StatusRead","members":[{"name":"mongo1:27017","state":"(not reachable/healthy)","health":0,"self":false,"optimeDate":{"$date":"1970-01-01T00:00:00Z"}},{"name":"mongo2:27017","state":"PRIMARY","health":1,"self":true,"optimeDate":{"$date":"2026-11-12T10:39:30Z"}},{"name":"mongo3:27017","state":"(not reachable/healthy)","health":0,"self":false,"optimeDate":{"$date":"1970-01-01T00:00:00Z"}}],"finishedAt":"2026-11-12T10:39:36.727Z","durationMs":63}
### bash run.sh status mongo2 (forsøg 3)
{"action":"status","operationId":null,"startedAt":"2026-11-12T10:39:40.420Z","readPreference":"nearest","readConcern":null,"writeConcern":null,"retryWrites":false,"retryReads":false,"contactedMember":"mongo2","outcome":"StatusRead","members":[{"name":"mongo1:27017","state":"(not reachable/healthy)","health":0,"self":false,"optimeDate":{"$date":"1970-01-01T00:00:00Z"}},{"name":"mongo2:27017","state":"SECONDARY","health":1,"self":true,"optimeDate":{"$date":"2026-11-12T10:39:40Z"}},{"name":"mongo3:27017","state":"(not reachable/healthy)","health":0,"self":false,"optimeDate":{"$date":"1970-01-01T00:00:00Z"}}],"finishedAt":"2026-11-12T10:39:40.483Z","durationMs":63}
### bash run.sh read BASE-MAJ primary
{"action":"read","operationId":"BASE-MAJ","startedAt":"2026-11-12T10:39:46.658Z","readPreference":"primary","readConcern":"local","writeConcern":null,"retryWrites":false,"retryReads":false,"outcome":"UnknownReadFailure","error":{"code":null,"codeName":null,"message":"getaddrinfo EAI_AGAIN mongo1","errorLabels":[],"response":null},"finishedAt":"2026-11-12T10:39:49.714Z","durationMs":3056}
exit=1
### bash run.sh read BASE-MAJ secondary
{"action":"read","operationId":"BASE-MAJ","startedAt":"2026-11-12T10:39:50.341Z","readPreference":"secondary","readConcern":"local","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":{"_id":"BASE-MAJ","tripId":"T102","status":"Cancelled","sourceVersion":2},"outcome":"Present","finishedAt":"2026-11-12T10:39:50.407Z","durationMs":67}
exit=0
### bash run.sh write NO-MAJ-ONE 1
{"action":"write","operationId":"NO-MAJ-ONE","startedAt":"2026-11-12T10:39:54.030Z","readPreference":"primary","readConcern":null,"writeConcern":{"w":1,"wtimeout":2000},"retryWrites":false,"retryReads":false,"outcome":"UnknownWriteOutcome","error":{"code":null,"codeName":null,"message":"getaddrinfo EAI_AGAIN mongo1","errorLabels":[],"response":null},"finishedAt":"2026-11-12T10:39:57.084Z","durationMs":3054}
exit=1
### bash run.sh write NO-MAJ-MAJ majority
{"action":"write","operationId":"NO-MAJ-MAJ","startedAt":"2026-11-12T10:39:57.719Z","readPreference":"primary","readConcern":null,"writeConcern":{"w":"majority","wtimeout":2000},"retryWrites":false,"retryReads":false,"outcome":"UnknownWriteOutcome","error":{"code":null,"codeName":null,"message":"getaddrinfo EAI_AGAIN mongo1","errorLabels":[],"response":null},"finishedAt":"2026-11-12T10:40:00.774Z","durationMs":3055}
exit=1
```

### Trin 4, verify uden primary og gendannelse

```
### bash run.sh verify BASE-MAJ (uimplementeret compareChange, ingen primary)
{"action":"verify","operationId":"BASE-MAJ","startedAt":"2026-11-12T10:40:20.852Z","readPreference":"primary","readConcern":"majority","writeConcern":null,"retryWrites":false,"retryReads":false,"outcome":"UnknownReadFailure","error":{"code":null,"codeName":null,"message":"getaddrinfo EAI_AGAIN mongo1","errorLabels":[],"response":null},"finishedAt":"2026-11-12T10:40:23.901Z","durationMs":3049}
exit=1
### bash run.sh up
 Container mobility-lecture10-mongo3-1 Healthy 
{"outcome":"Ready","replicaSet":"rs0","at":"2026-11-12T10:40:36.581Z"}
### bash run.sh status mongo2
{"action":"status","operationId":null,"startedAt":"2026-11-12T10:40:37.207Z","readPreference":"nearest","readConcern":null,"writeConcern":null,"retryWrites":false,"retryReads":false,"contactedMember":"mongo2","outcome":"StatusRead","members":[{"name":"mongo1:27017","state":"SECONDARY","health":1,"self":false,"optimeDate":{"$date":"2026-11-12T10:40:33Z"}},{"name":"mongo2:27017","state":"PRIMARY","health":1,"self":true,"optimeDate":{"$date":"2026-11-12T10:40:33Z"}},{"name":"mongo3:27017","state":"SECONDARY","health":1,"self":false,"optimeDate":{"$date":"2026-11-12T10:40:33Z"}}],"finishedAt":"2026-11-12T10:40:37.276Z","durationMs":69}
```

### Trin 5 og 6

```
### bash run.sh check
{"test":"no document","outcome":"Pass"}
{"test":"matching document","outcome":"Pass"}
{"test":"different ID","outcome":"Pass"}
{"test":"different trip","outcome":"Pass"}
{"test":"different status","outcome":"Pass"}
{"test":"different version","outcome":"Pass"}
{"test":"missing version","outcome":"Pass"}
{"passed":7,"failed":0}
exit=0
### bash run.sh write RECOVERED-01 majority
{"action":"write","operationId":"RECOVERED-01","startedAt":"2026-11-12T10:42:25.820Z","readPreference":"primary","readConcern":null,"writeConcern":{"w":"majority","wtimeout":2000},"retryWrites":false,"retryReads":false,"result":{"n":1,"electionId":{"$oid":"7fffffff0000000000000003"},"opTime":{"ts":{"$timestamp":{"t":1794480145,"i":1}},"t":3},"ok":1,"$clusterTime":{"clusterTime":{"$timestamp":{"t":1794480145,"i":1}},"signature":{"hash":{"$binary":{"base64":"AAAAAAAAAAAAAAAAAAAAAAAAAAA=","subType":"00"}},"keyId":0}},"operationTime":{"$timestamp":{"t":1794480145,"i":1}}},"outcome":"Acknowledged","finishedAt":"2026-11-12T10:42:25.887Z","durationMs":67}
exit=0
### bash run.sh verify BASE-MAJ BASE-ONE FAILOVER-01 FAILOVER-02 ACK-ALL NO-MAJ-ONE NO-MAJ-MAJ RECOVERED-01 NEVER-SENT
{"action":"verify","operationId":"BASE-MAJ","startedAt":"2026-11-12T10:42:26.537Z","readPreference":"primary","readConcern":"majority","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":{"_id":"BASE-MAJ","tripId":"T102","status":"Cancelled","sourceVersion":2},"outcome":"PresentMatches","finishedAt":"2026-11-12T10:42:26.608Z","durationMs":71}
{"action":"verify","operationId":"BASE-ONE","startedAt":"2026-11-12T10:42:26.608Z","readPreference":"primary","readConcern":"majority","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":{"_id":"BASE-ONE","tripId":"T102","status":"Cancelled","sourceVersion":2},"outcome":"PresentMatches","finishedAt":"2026-11-12T10:42:26.617Z","durationMs":9}
{"action":"verify","operationId":"FAILOVER-01","startedAt":"2026-11-12T10:42:26.617Z","readPreference":"primary","readConcern":"majority","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":{"_id":"FAILOVER-01","tripId":"T102","status":"Cancelled","sourceVersion":2},"outcome":"PresentMatches","finishedAt":"2026-11-12T10:42:26.626Z","durationMs":9}
{"action":"verify","operationId":"FAILOVER-02","startedAt":"2026-11-12T10:42:26.626Z","readPreference":"primary","readConcern":"majority","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":{"_id":"FAILOVER-02","tripId":"T102","status":"Cancelled","sourceVersion":2},"outcome":"PresentMatches","finishedAt":"2026-11-12T10:42:26.636Z","durationMs":10}
{"action":"verify","operationId":"ACK-ALL","startedAt":"2026-11-12T10:42:26.636Z","readPreference":"primary","readConcern":"majority","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":{"_id":"ACK-ALL","tripId":"T102","status":"Cancelled","sourceVersion":2},"outcome":"PresentMatches","finishedAt":"2026-11-12T10:42:26.644Z","durationMs":8}
{"action":"verify","operationId":"NO-MAJ-ONE","startedAt":"2026-11-12T10:42:26.644Z","readPreference":"primary","readConcern":"majority","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":null,"outcome":"AbsentAtVerification","finishedAt":"2026-11-12T10:42:26.652Z","durationMs":8}
{"action":"verify","operationId":"NO-MAJ-MAJ","startedAt":"2026-11-12T10:42:26.652Z","readPreference":"primary","readConcern":"majority","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":null,"outcome":"AbsentAtVerification","finishedAt":"2026-11-12T10:42:26.661Z","durationMs":9}
{"action":"verify","operationId":"RECOVERED-01","startedAt":"2026-11-12T10:42:26.661Z","readPreference":"primary","readConcern":"majority","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":{"_id":"RECOVERED-01","tripId":"T102","status":"Cancelled","sourceVersion":2},"outcome":"PresentMatches","finishedAt":"2026-11-12T10:42:26.667Z","durationMs":6}
{"action":"verify","operationId":"NEVER-SENT","startedAt":"2026-11-12T10:42:26.668Z","readPreference":"primary","readConcern":"majority","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":null,"outcome":"AbsentAtVerification","finishedAt":"2026-11-12T10:42:26.675Z","durationMs":7}
exit=0
```

### Trin 7, prøve AI-forslaget (mongo1 stoppet, kun mongo2 og mongo3 oppe)

```
### bash run.sh status mongo2 (før)
{"action":"status","operationId":null,"startedAt":"2026-11-12T10:44:29.905Z","readPreference":"nearest","readConcern":null,"writeConcern":null,"retryWrites":false,"retryReads":false,"contactedMember":"mongo2","outcome":"StatusRead","members":[{"name":"mongo1:27017","state":"SECONDARY","health":1,"self":false,"optimeDate":{"$date":"2026-11-12T10:44:23Z"}},{"name":"mongo2:27017","state":"PRIMARY","health":1,"self":true,"optimeDate":{"$date":"2026-11-12T10:44:23Z"}},{"name":"mongo3:27017","state":"SECONDARY","health":1,"self":false,"optimeDate":{"$date":"2026-11-12T10:44:23Z"}}],"finishedAt":"2026-11-12T10:44:29.971Z","durationMs":66}
### docker compose stop mongo1
 Container mobility-lecture10-mongo1-1 Stopping 
 Container mobility-lecture10-mongo1-1 Stopped 
### bash run.sh status mongo2
{"action":"status","operationId":null,"startedAt":"2026-11-12T10:44:46.132Z","readPreference":"nearest","readConcern":null,"writeConcern":null,"retryWrites":false,"retryReads":false,"contactedMember":"mongo2","outcome":"StatusRead","members":[{"name":"mongo1:27017","state":"(not reachable/healthy)","health":0,"self":false,"optimeDate":{"$date":"1970-01-01T00:00:00Z"}},{"name":"mongo2:27017","state":"PRIMARY","health":1,"self":true,"optimeDate":{"$date":"2026-11-12T10:44:43Z"}},{"name":"mongo3:27017","state":"SECONDARY","health":1,"self":false,"optimeDate":{"$date":"2026-11-12T10:44:43Z"}}],"finishedAt":"2026-11-12T10:44:46.200Z","durationMs":68}
### bash run.sh verify ACK-ALL
{"action":"verify","operationId":"ACK-ALL","startedAt":"2026-11-12T10:44:46.878Z","readPreference":"primary","readConcern":"majority","writeConcern":null,"retryWrites":false,"retryReads":false,"actual":{"_id":"ACK-ALL","tripId":"T102","status":"Cancelled","sourceVersion":2},"outcome":"PresentMatches","finishedAt":"2026-11-12T10:44:46.945Z","durationMs":67}
exit=0
### docker compose start mongo1 og bash run.sh up
 Container mobility-lecture10-mongo1-1 Starting 
 Container mobility-lecture10-mongo1-1 Started 
{"outcome":"Ready","replicaSet":"rs0","at":"2026-11-12T10:44:53.208Z"}
### bash run.sh status mongo2 (efter)
{"action":"status","operationId":null,"startedAt":"2026-11-12T10:45:01.869Z","readPreference":"nearest","readConcern":null,"writeConcern":null,"retryWrites":false,"retryReads":false,"contactedMember":"mongo2","outcome":"StatusRead","members":[{"name":"mongo1:27017","state":"SECONDARY","health":1,"self":false,"optimeDate":{"$date":"2026-11-12T10:44:53Z"}},{"name":"mongo2:27017","state":"PRIMARY","health":1,"self":true,"optimeDate":{"$date":"2026-11-12T10:44:53Z"}},{"name":"mongo3:27017","state":"SECONDARY","health":1,"self":false,"optimeDate":{"$date":"2026-11-12T10:44:53Z"}}],"finishedAt":"2026-11-12T10:45:01.931Z","durationMs":62}
```
