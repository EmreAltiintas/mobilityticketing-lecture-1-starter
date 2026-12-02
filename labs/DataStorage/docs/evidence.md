# Cloud Storage: evidence

Alt output nedenfor er rigtigt output fra kørslen. Bucket: `mobility-archive-lab`. Object key: `validation-exports/2026-11-20/validations.jsonl`. Versioning er Enabled.

## Kørsler

Sektionerne A til F og Final svarer til forsøgene i opgaven. I B blev `receipts/R-002.json` ændret (Sha256 sat til 64 nuller) og derefter gendannet fra backup. Dette er den eneste manuelle ændring af receipts.

### A

$ report publish R-001 fixtures/validations-v1.jsonl
Saved R-001
exit code: 0

$ report stage R-002 fixtures/validations-v2.jsonl
6b6719fd-f969-403a-ae80-8fa6983e7987
exit code: 0

$ show_reports
 report_id | row_count | supersedes |              version_id              |                              sha256                              
-----------+-----------+------------+--------------------------------------+------------------------------------------------------------------
 R-001     |         3 |            | 214a0850-d945-45d2-b50d-1f42f8eaa6ec | 3a41a3be76217883a3790a0c8889e53278575188dd5b61cf85226e6210ba4a2f
(1 row)

exit code: 0

$ s3 s3api list-object-versions --bucket mobility-archive-lab --prefix validation-exports/2026-11-20/validations.jsonl
{
    "Versions": [
        {
            "ETag": "\"84cede09f4a5aa8ea99627ed9713a705\"",
            "Size": 404,
            "StorageClass": "STANDARD",
            "Key": "validation-exports/2026-11-20/validations.jsonl",
            "VersionId": "6b6719fd-f969-403a-ae80-8fa6983e7987",
            "IsLatest": true,
            "LastModified": "2026-11-23T08:51:31.115000+00:00",
            "Owner": {
                "DisplayName": "minio",
                "ID": "02d6176db174dc93cb1b899f7c6078f08654445fe8cf1b6ce98d8855f66bdbf4"
            }
        },
        {
            "ETag": "\"bb2ac15f906649c56b5372986e88cd92\"",
            "Size": 303,
            "StorageClass": "STANDARD",
            "Key": "validation-exports/2026-11-20/validations.jsonl",
            "VersionId": "214a0850-d945-45d2-b50d-1f42f8eaa6ec",
            "IsLatest": false,
            "LastModified": "2026-11-23T08:51:28.899000+00:00",
            "Owner": {
                "DisplayName": "minio",
                "ID": "02d6176db174dc93cb1b899f7c6078f08654445fe8cf1b6ce98d8855f66bdbf4"
            }
        }
    ],
    "RequestCharged": null,
    "Prefix": "validation-exports/2026-11-20/validations.jsonl"
}
exit code: 0

$ report verify R-002
UnknownReport
exit code: 3

$ report verify R-001
Matches
exit code: 0
### B

$ report recover R-002 R-001
Recovery refused: Mismatch.
exit code: 1

$ show_reports
 report_id | row_count | supersedes |              version_id              |                              sha256                              
-----------+-----------+------------+--------------------------------------+------------------------------------------------------------------
 R-001     |         3 |            | 214a0850-d945-45d2-b50d-1f42f8eaa6ec | 3a41a3be76217883a3790a0c8889e53278575188dd5b61cf85226e6210ba4a2f
(1 row)

exit code: 0
### C

$ show_reports
 report_id | row_count | supersedes |              version_id              |                              sha256                              
-----------+-----------+------------+--------------------------------------+------------------------------------------------------------------
 R-001     |         3 |            | 214a0850-d945-45d2-b50d-1f42f8eaa6ec | 3a41a3be76217883a3790a0c8889e53278575188dd5b61cf85226e6210ba4a2f
(1 row)

exit code: 0

$ s3 s3api list-object-versions --bucket mobility-archive-lab --prefix validation-exports/2026-11-20/validations.jsonl --query Versions[].[VersionId,IsLatest,Size] --output text
6b6719fd-f969-403a-ae80-8fa6983e7987	True	404
214a0850-d945-45d2-b50d-1f42f8eaa6ec	False	303
exit code: 0

$ report recover R-002 R-999
23503: insert or update on table "reports" violates foreign key constraint "reports_supersedes_fkey"

DETAIL: Detail redacted as it may contain sensitive data. Specify 'Include Error Detail' in the connection string to include this information.
exit code: 1

$ report recover R-002 R-001
Saved R-002
exit code: 0

$ report recover R-002 R-001
Saved R-002
exit code: 0

$ report verify R-001
Matches
exit code: 0

$ report verify R-002
Matches
exit code: 0

$ show_reports
 report_id | row_count | supersedes |              version_id              |                              sha256                              
-----------+-----------+------------+--------------------------------------+------------------------------------------------------------------
 R-001     |         3 |            | 214a0850-d945-45d2-b50d-1f42f8eaa6ec | 3a41a3be76217883a3790a0c8889e53278575188dd5b61cf85226e6210ba4a2f
 R-002     |         4 | R-001      | 6b6719fd-f969-403a-ae80-8fa6983e7987 | 545370b304ada29a502c2e9430fe20d36d62f5bf527729220e24bd7fb81c4641
(2 rows)

exit code: 0

$ s3 s3api list-object-versions --bucket mobility-archive-lab --prefix validation-exports/2026-11-20/validations.jsonl --query Versions[].[VersionId,IsLatest,Size] --output text
6b6719fd-f969-403a-ae80-8fa6983e7987	True	404
214a0850-d945-45d2-b50d-1f42f8eaa6ec	False	303
exit code: 0
### D

$ lab_compose stop object-store
 Container mobility-storage-lab-object-store-1 Stopping 
 Container mobility-storage-lab-object-store-1 Stopped 
exit code: 0

$ report verify R-001
ReadFailed
exit code: 5

$ lab_compose up -d object-store
 Container mobility-storage-lab-object-store-1 Starting 
 Container mobility-storage-lab-object-store-1 Started 
exit code: 0

$ s3 s3api list-buckets --query Buckets[].Name --output text
mobility-archive-lab
exit code: 0

$ report verify R-001
Matches
exit code: 0
### E

$ lab_compose stop postgres
 Container mobility-storage-lab-postgres-1 Stopping 
 Container mobility-storage-lab-postgres-1 Stopped 
exit code: 0

$ report verify R-001
CatalogueReadFailed
exit code: 4

$ lab_compose up -d postgres object-store
 Container mobility-storage-lab-object-store-1 Running 
 Container mobility-storage-lab-postgres-1 Starting 
 Container mobility-storage-lab-postgres-1 Started 
exit code: 0

$ lab_compose ps
NAME                                  IMAGE                                     COMMAND                  SERVICE        CREATED              STATUS                    PORTS
mobility-storage-lab-object-store-1   pgsty/silo:RELEASE.2026-11-12T00-00-00Z   "/usr/bin/docker-ent…"   object-store   About a minute ago   Up 27 seconds             127.0.0.1:19011->9000/tcp
mobility-storage-lab-postgres-1       postgres:17                               "docker-entrypoint.s…"   postgres       About a minute ago   Up 12 seconds (healthy)   127.0.0.1:25411->5432/tcp
exit code: 0

$ report verify R-001
Matches
exit code: 0
### F

$ report recover R-002
ReportConflict
exit code: 1

$ show_reports
 report_id | row_count | supersedes |              version_id              |                              sha256                              
-----------+-----------+------------+--------------------------------------+------------------------------------------------------------------
 R-001     |         3 |            | 214a0850-d945-45d2-b50d-1f42f8eaa6ec | 3a41a3be76217883a3790a0c8889e53278575188dd5b61cf85226e6210ba4a2f
 R-002     |         4 | R-001      | 6b6719fd-f969-403a-ae80-8fa6983e7987 | 545370b304ada29a502c2e9430fe20d36d62f5bf527729220e24bd7fb81c4641
(2 rows)

exit code: 0
### Final

$ dotnet build src/MobilityTicketing.Reports
  Determining projects to restore...
  All projects are up-to-date for restore.
C:\Program Files\dotnet\sdk\11.0.100-rc.3.26522.148\Sdks\Microsoft.NET.Sdk\targets\Microsoft.NET.RuntimeIdentifierInference.targets(385,5): message NETSDK1057: You are using a preview version of .NET. See: https://aka.ms/dotnet-support-policy [C:\Users\PITA\OneDrive\Skrivebord\PBSW\Databases for Developers\mobilityticketing-lecture-11-starter-main\src\MobilityTicketing.Reports\MobilityTicketing.Reports.csproj]
C:\Program Files\dotnet\sdk\11.0.100-rc.3.26522.148\Sdks\Microsoft.NET.Sdk\targets\Microsoft.NET.RuntimeIdentifierInference.targets(385,5): message NETSDK1057: You are using a preview version of .NET. See: https://aka.ms/dotnet-support-policy [C:\Users\PITA\OneDrive\Skrivebord\PBSW\Databases for Developers\mobilityticketing-lecture-11-starter-main\src\MobilityTicketing.Reports.Infrastructure\MobilityTicketing.Reports.Infrastructure.csproj]
  MobilityTicketing.Reports.Application -> C:\Users\PITA\OneDrive\Skrivebord\PBSW\Databases for Developers\mobilityticketing-lecture-11-starter-main\src\MobilityTicketing.Reports.Application\bin\Debug\net8.0\MobilityTicketing.Reports.Application.dll
  MobilityTicketing.Reports.Infrastructure -> C:\Users\PITA\OneDrive\Skrivebord\PBSW\Databases for Developers\mobilityticketing-lecture-11-starter-main\src\MobilityTicketing.Reports.Infrastructure\bin\Debug\net8.0\MobilityTicketing.Reports.Infrastructure.dll
  MobilityTicketing.Reports -> C:\Users\PITA\OneDrive\Skrivebord\PBSW\Databases for Developers\mobilityticketing-lecture-11-starter-main\src\MobilityTicketing.Reports\bin\Debug\net8.0\MobilityTicketing.Reports.dll

Build succeeded.
    0 Warning(s)
    0 Error(s)

Time Elapsed 00:00:00.20
exit code: 0

$ report verify R-001
Matches
exit code: 0

$ report verify R-002
Matches
exit code: 0

## Observationer

- A: Version 1 (`214a0850-...`, 3 rækker, 303 bytes) og version 2 (`6b6719fd-...`, 4 rækker, 404 bytes) ligger begge i bucket. Version 2 er current. Kun R-001 er i catalogue, fordi `stage` kun uploader og skriver receipt. Catalogue-rækken oprettes først i `recover`. `verify R-002` giver UnknownReport (exit 3).
- B: Receipten havde forkert checksum. `recover` afviste med Mismatch (exit 1). Catalogue er uændret. Backup er gendannet.
- C: Et ikke-eksisterende predecessor (R-999) giver foreign key-fejl i PostgreSQL (exit 1). Ingen række, ingen ny PUT, receipten består. Første `recover R-002 R-001` gemmer rækken. Anden giver samme svar. Versionslisten er identisk før og efter. Kun catalogue ændrede sig: R-002 kom til med supersedes = R-001.
- D: Object store nede giver ReadFailed (exit 5). Efter genstart giver verify Matches (exit 0).
- E: PostgreSQL nede giver CatalogueReadFailed (exit 4). Forskellen fra D er hvilken ejer der ikke svarer: catalogue i E, object storage i D. Efter genstart af begge er verify Matches.
- F: `recover R-002` uden predecessor, efter R-002 findes med supersedes = R-001, giver ReportConflict (exit 1). Rækken adskiller sig kun på supersedes, så adapteret afviser den. R-001 og R-002 er uændrede i catalogue.

## Svar

### 1. Ownership

- De oprindelige validation rows og report catalogue ejes af PostgreSQL. Catalogue har report ID, predecessor, forventet checksum, row count, bucket, object key og version ID.
- Eksportens bytes ejes af object storage (bucket, object key og version ID).
- Pending upload ejes af den lokale receipt. Den har version ID og de forventede målinger, indtil catalogue-rækken er committed.
- Et API der får R-001 slår først rækken op i catalogue (`FindAsync`). Rækken giver bucket, object key og version ID `214a0850-...`. Så kalder API `ReadVersionAsync` med de tre værdier og måler bytes (SHA-256 og antal newlines). Resultatet er den tre rækker lange eksport, selvom den fire rækker lange eksport er current på samme key. `get-object` uden `--version-id` ville have givet den forkerte.

### 2. Safe retries

- Failed PUT: Receipten er reserveret men tom. Der kan ligge en version i bucket, eller ingen. Kalderen ser en exception. Man skal undersøge bucket (list-object-versions) før en ny PUT, fordi en retry kan lave endnu en version. Reserve afviser en ny `stage` for samme ID.
- Failed catalogue write med receipt: Versionen findes, receipten har version ID og målinger, catalogue har ingen række. Kalderen ser en CatalogueException (se C). Retry af `recover` er sikker, fordi den bruger den registrerede version og aldrig laver PUT.
- Crash før receipt er skrevet: En version kan findes i bucket uden at nogen har dens version ID. Receipten er tom. Der må ikke laves ny PUT før bucket er undersøgt. Versionen kan findes via list-object-versions og receipten skrives manuelt, hvis målingerne passer.
- Identisk recovery kan lykkes to gange, fordi INSERT bruger `ON CONFLICT DO NOTHING`, og en eksisterende række med samme værdier tæller som succes. Det ses i C. I F er predecessor ændret, og så afvises det som ReportConflict. R-001 var uændret bagefter.

### 3. Access and retention

- Kaldets ret til at læse en rapport skal tjekkes i API-laget før catalogue resolve og før object read, aldrig efter. Ellers har man allerede hentet bytes eller afsløret at rapporten findes.
- App-identiteten skal have `s3:PutObject` til upload og `s3:GetObjectVersion` til at læse en bestemt version. Den skal ikke have delete.
- En cleanup job skelner sådan: Findes en receipt men ingen catalogue-række, er det en pending upload. Refererer en catalogue-række til bucket, object key og version ID, er versionen en published report og må ikke slettes.
- Lifecycle rules på en versioned bucket skal have deres egen noncurrent-version expiration. De bliver ikke stoppet af bucket policy. Udløber en version som en rapport stadig refererer til, giver verify ReadFailed og ikke Mismatch.
- Fejlet read kan ikke skelne ændrede bytes fra manglende adgang eller manglende objekt (D): Uden `s3:ListBucket` giver et manglende objekt 403, med giver det 404. ReadFailed betyder derfor kun at bytes ikke kunne læses.
- ETag er kun MD5 for single-part uploads uden KMS. Derfor bruger rapporten egen SHA-256 og row count.
