# Bookshelf

A reading list for books I want to read, am reading, and have finished. Each
book can have notes with an optional page number. Accounts keep shelves
separate, and PostgreSQL is the system of record for users, sessions, books,
and notes.

## How it works

Browser requests go to the Next.js route at `app/api/[...path]/route.ts`. That
route forwards them to the Lambda Function URL in `BOOKSHELF_API_URL`, including
the session cookie. The Lambda handler uses `pg` to query PostgreSQL. The web
app does not persist the library in browser storage.

The deployed database is Amazon RDS for PostgreSQL. Terraform gives the Lambda
function private network access to RDS and retrieves its RDS-managed master
secret from Secrets Manager. Local development uses the same Lambda handler and
repository with a `DATABASE_URL`.

Authentication is implemented in the Lambda API:

- Passwords use scrypt with a random 16-byte salt and a 64-byte derived key.
  The encoded parameters, salt, and hash are stored; the password is not.
- A session is a random 256-bit token in an `HttpOnly`, `SameSite=Lax` cookie.
  Only its SHA-256 hash is stored in the `sessions` table.
- Database expiry and cookie expiry use the same `SESSION_TTL_SECONDS` value.
  Expired or unknown sessions cannot read or write, and sign-out deletes the
  session. `COOKIE_SECURE=true` is used by the deployed infrastructure.
- Every book query includes its owner. Every note query joins the parent book
  and checks that owner, so child records cannot be accessed across accounts.
- JSON writes require `Content-Type: application/json`. Browser origins are
  checked against `ALLOWED_ORIGIN`; the Next.js route forwards the origin.

## Local setup

Requirements: Node.js 22, npm, and PostgreSQL 16.

```bash
npm ci
cp .env.example .env.local
```

Edit `.env.local` with a local database connection and, if using the seed,
choose `SEED_EMAIL` and a `SEED_PASSWORD` of at least 12 characters. The default
API URL points to the local Lambda adapter and `COOKIE_SECURE=false` permits an
HTTP development session.

Create the database, apply the migrations, and optionally load the synthetic
shelf:

```bash
createdb bookshelf
npm run db:migrate
npm run db:seed
```

The seed uses stable IDs and timestamps for four books and three notes. Running
it again updates those same rows, but it refuses IDs owned by another account
and rolls back. It is intended for a synthetic database, and its account
password is always supplied through the environment.

Run the API and web app in separate terminals:

```bash
npm run dev:api
```

```bash
npm run dev
```

Open http://localhost:3000. Sign in with the seeded account or create another
account through the form. Add books, add notes, and change reading status;
each change is saved through the API and read back from PostgreSQL.

## API

All routes except registration, login, and logout require a valid session.

| Method | Path | Behavior |
| --- | --- | --- |
| `POST` | `/auth/register` | Create an account and session |
| `POST` | `/auth/login` | Verify credentials and create a session |
| `POST` | `/auth/logout` | Delete the current session |
| `GET` | `/auth/me` | Return the current account |
| `GET`, `POST` | `/books` | List the shelf and its notes, or create a book |
| `GET`, `PATCH`, `DELETE` | `/books/:id` | Read, update, or delete a book |
| `GET`, `POST` | `/books/:id/notes` | List or create child notes |
| `GET`, `PATCH`, `DELETE` | `/notes/:id` | Read, update, or delete a child note |

`db/migrations/001_initial.sql` defines users, books, notes, and sessions.
Notes reference books with `ON DELETE CASCADE`; books, notes, and sessions also
cascade when their user is deleted. `npm run db:migrate` records applied files
in `schema_migrations` and uses an advisory lock to prevent concurrent runs.
The seed entry point is `db/seed.ts`, used by both `npm run db:seed` and the
offline checks.

## AWS infrastructure

The Terraform configuration in `infrastructure/` defines:

- a private RDS PostgreSQL instance with encrypted storage and backups;
- a Node.js 22 Lambda function and its public Function URL;
- IAM roles limited to Lambda execution, VPC access, logs, and the database
  secret;
- security groups that allow PostgreSQL only from the Lambda function; and
- private Secrets Manager and CloudWatch Logs endpoints in the default VPC.

Provider versions are fixed in `versions.tf` and `.terraform.lock.hcl`. Build
the bundle before running Terraform:

```bash
npm run build:lambda
terraform -chdir=infrastructure init
terraform -chdir=infrastructure plan \
  -var="aws_region=us-east-1" \
  -var="web_app_origin=https://reading.example.com"
terraform -chdir=infrastructure apply \
  -var="aws_region=us-east-1" \
  -var="web_app_origin=https://reading.example.com"
```

The configuration uses the account's default VPC and subnets. After applying,
run `npm run db:migrate` with `DATABASE_URL` pointing to RDS from an environment
with private database access. Set the web app's `BOOKSHELF_API_URL` to the
`api_url` output. `web_app_origin` must be the web app's exact HTTP(S) origin
without a path or trailing slash. The database endpoint and managed secret ARN
are also outputs; passwords are not printed.

## Checks

Install dependencies first, then run:

```bash
npm run check:offline
```

This check needs the Terraform CLI but no AWS credentials. It runs ESLint,
TypeScript, the offline tests, the Lambda bundle, Terraform formatting and
validation, and the production Next.js build. Terraform provider installation
may require network access.

`npm run test:offline` executes the real migration and PostgreSQL repository
against an embedded PostgreSQL engine. Its 12 tests cover password hashing and
verification, session cookies and expiry, rejected unauthenticated and
cross-site access, book and note CRUD, cross-account ownership checks, foreign
keys, cascade deletes, logout, repeatable synthetic seeds, and Function URL
request and response adaptation.

A browser check is available when Chrome or Chromium is installed:

```bash
CHROME_BIN=/path/to/chrome npm run test:browser
```

It starts Next.js and the Lambda handler with an embedded database, then checks
registration, seeded reads, adding a book, adding a note, changing status,
reload persistence, sign-out, and the original page dimensions. It also checks
that the browser uses only the same-origin `/api` integration and does not write
the library to browser storage. Screenshots are written to `.artifacts/browser`.

Checks completed in this workspace:

- `npm run check:offline`, including all 12 offline tests, valid Terraform, and
  a successful production build;
- the browser check with an installed Chrome; and
- `npm audit --omit=dev`, with no production dependency vulnerabilities found.

### Live behavior not exercised

The checks do not deploy or invoke AWS resources. RDS connectivity, RDS secret
retrieval, IAM enforcement, VPC endpoints, CloudWatch delivery, Lambda Function
URL behavior, and HTTPS cookie delivery remain untested live. Migration and
seed commands have not been run against RDS, and Terraform has not been planned
or applied against an AWS account.

## Main files

- `app/` — the reading-list screens and same-origin API forwarding route
- `store/` — shared API types, browser API client, and React data provider
- `lambda/` — routing, authentication, PostgreSQL repository, AWS adapter, and
  local HTTP adapter
- `db/` — schema migration and deterministic synthetic records
- `scripts/` — migration, seed, and Lambda bundle commands
- `infrastructure/` — Terraform for RDS, Lambda, IAM, secrets, and networking
- `tests/` — credential-free SQL/API and browser checks
