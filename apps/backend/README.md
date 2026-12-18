# ci check registration
# FedEx Cargobase shipment flow

The Cargobase FedEx review page is a prototype. Shipment creation and email
are disabled by default by `FEDEX_SHIPMENT_CREATION_ENABLED=False`. Do not
enable them until the implementation, permissions, shipment persistence, and
sandbox behavior have been reviewed. The default FedEx URL is the sandbox.
Keep FedEx credentials and the billing account number in backend environment
variables.

Required backend variables:

- `FEDEX_API_KEY`
- `FEDEX_SECRET_KEY`
- `FEDEX_ACCOUNT_NUMBER`
- `FEDEX_BASE_URL` (defaults to `https://apis-sandbox.fedex.com`)

The review page can request sandbox account-rate estimates through FedEx Rates
and Transit Times API independently of the shipment creation flag. Rate requests
require an active company membership with permission to view prices. Compare
up to five manually selected ship dates; each date is a separate API request.
The quotes do not confirm service availability and do not necessarily include
customs, insurance, special services, or future pickup charges. Package
dimensions must be positive whole numbers, in the selected unit.
The estimated billing weight and rating method are displayed only when supplied
by FedEx. Cargobase dimensions in centimetres are converted to the nearest whole
inch (minimum one inch); operators must verify the result. The fixed packaging
type `YOUR_PACKAGING` is only appropriate for customer-provided packaging.
The review form marks which fields are required for rates, shipment creation,
or both. Rate estimates use `FEDEX_ACCOUNT_NUMBER`; the shipment transport payer
is selected separately when creating the label. International rates and
shipments require commodity details, while the invoice and duties payer are
required for international shipment creation.

The FedEx review page can preview and apply the most recent created shipment
per company and sender name/address. It copies parties and package dimensions,
not the CB number, service, date, invoice, payment accounts, or customs items.
Notification preferences are snapshotted for new shipments and must be reviewed
and saved to the current CB when reused. Older shipments can show the preferences
currently saved for their CB, identified as potentially changed; if unavailable,
the current preferences remain unchanged. Named commodity templates are stored
per company and are applied separately. Operators must review all reused details,
especially customs descriptions and values, against the new shipment and invoice.

For rate errors, GPC identifies known FedEx error codes without exposing raw
provider messages. `SYSTEM.UNAVAILABLE.EXCEPTION` indicates an unavailable
service and does not identify a faulty form field. Unknown codes remain visible
for support; they cannot reliably identify which field needs correction.

Run `python manage.py migrate` to create the FedEx address, notification
preference, shipment, label, and manual Cargobase shipment tables. Saved addresses are shared within the
active company, and notification preferences are stored per company and CB.
Both require an active company membership with price-view permission.

For saved third-party FedEx transport accounts, install backend requirements and
set `FEDEX_ACCOUNT_ENCRYPTION_KEY` to a Fernet key in the backend environment.
Generate one locally with
`python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`
and store it securely, separately from database backups; do not commit or share it.
Keep the same key across restarts and deployments: losing or changing it makes
previously saved accounts unreadable unless they are re-encrypted. Accounts
are encrypted in the database, shared only with authorized company operators,
and displayed by name and last four characters. MYACCOUNT uses the configured
`FEDEX_ACCOUNT_NUMBER`; the FedEx API receives the `SENDER` payment type.

DHL Express rating is a separate sandbox integration from DHL tracking. Set
`DHL_EXPRESS_TEST_API_KEY`, `DHL_EXPRESS_TEST_SECRET_KEY` and
`DHL_EXPRESS_TEST_ACCOUNT_NUMBER` in the backend environment, using the
credentials and account authorized for the MyDHL API test environment.
`DHL_EXPRESS_TIMEOUT_SECONDS` defaults to 20. Do not put credentials in the
frontend or commit them. The rating endpoint is fixed to
`https://express.api.dhl.com/mydhlapi/test/rates` and cannot create shipments.
Operators must supply the origin's local shipment time and UTC offset, specify
whether customs declaration is required, and provide a declared value and
currency when applicable. Rates and delivery times are estimates; they do not
confirm service availability, customs charges or a shipment. DHL notification
preferences are stored separately from FedEx, but do not send any email yet.

Gmail search and in-thread replies are a local test. Configure the backend environment with
`GOOGLE_GMAIL_CLIENT_ID`, `GOOGLE_GMAIL_CLIENT_SECRET`,
`GOOGLE_GMAIL_REDIRECT_URI=http://localhost:3000/api/gmail/oauth/callback`,
and `GOOGLE_GMAIL_TOKEN_ENCRYPTION_KEY`. Generate the latter with
`python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`
and keep it private and stable. The Google OAuth web client must have the exact
redirect URI above, and the Gmail API must be enabled. OAuth requests
`gmail.readonly` and `gmail.send`; connections authorized before the send
scope was added must be reconnected. Each operator connects their
own Gmail account. Refresh tokens are encrypted at rest per company and user.
Search accepts a CB number and queries Gmail by subject, returning only
matching message headers and a short snippet so the operator can select the
message and verify To/Cc. The integration does not store email content. Keep the Google OAuth app in Testing and limit it to authorized test
users; this restricted Gmail scope may require Google's app verification and
security assessment before production use. In Testing, refresh tokens expire
after about 7 days.

`GET /integrations/gmail/reply/preview/` and `POST /integrations/gmail/reply/`
reply inside the selected message's thread (`threadId`, `In-Reply-To`,
`References`, matching `Re:` subject) attaching the stored FedEx label PDFs. The
backend re-reads the selected message, so recipients may only be removed, never
added beyond the original From/Reply-To/To/Cc. Each reply is recorded in
`GmailReply`; one sent or uncertain reply per shipment blocks another send, and
a timeout or Gmail 5xx is stored as `uncertain` (verify in Gmail Sent before
clearing it in the admin).

An operator can save a Cargobase CB without a carrier if a quote's freight
contains `On board courier (OBC)` or its title contains
`Hand Carry & Ground Expedite`. The system stores the CB, chosen quote and
available origin and destination country codes, not the full Cargobase details.
It blocks FedEx creation for the saved CB, and disables the carrier buttons on
the Cargobase page. Authorized operators can upload or replace one proof of
delivery in Mis envíos (PDF, PNG or JPEG, at most 5 MiB), stored in the
database and downloadable only within the active company. Mis envíos groups
records by same-country or cross-border routes and filters by provider;
records without both country codes are shown under Por clasificar, including
manual CBs saved before country codes were recorded.
Skydropx's standalone flow does not carry a CB number and cannot enforce this
block outside the Cargobase screen.

Shipment creation remains disabled unless `FEDEX_SHIPMENT_CREATION_ENABLED` is
explicitly enabled, and the backend independently rejects creation unless
`FEDEX_BASE_URL` is exactly `https://apis-sandbox.fedex.com`. The sandbox flow
accepts US-to-US, US-to-Canada, Mexico-to-US, US-to-China, Mexico-to-China
and China-to-US shipments with
`DROPOFF_AT_FEDEX_LOCATION`; it does not schedule a pickup. International
creation is experimental and requires sandbox testing, including account access to electronic trade
documents and the selected service. Operators enter and verify each commodity
and its unit and total values against the commercial invoice. International
rate requests include these customs details and changing them invalidates the
selected estimate. The quote does not upload the invoice or create a shipment.

For international creation, select a commercial invoice PDF (up to 1 MiB) and
confirm that the entered customs details match it. At creation, the backend
uploads the PDF to FedEx and associates the returned document ID with the
shipment; if upload is not confirmed it does not request the shipment. The PDF
is not stored in GPC, and must be selected again after reloading the page.
FedEx accepting the upload and shipment does not independently confirm actual
customs clearance. PDF validation checks the header and size, not the contents
or customs compliance.

China-to-US creation has not yet been verified against FedEx sandbox. A
successful rate does not guarantee shipment acceptance.
The examples at `/examples/fedex-invoice-sandbox.html` and
`/examples/fedex-us-china-sandbox.html` and `/examples/fedex-mx-china-sandbox.html`
contain fictional data and are not real customs documents. Verify all returned
labels before using the email features. China-to-US currently requires the
operator to provide a commercial invoice; use specific commodity descriptions
and verify HS codes, origin, weights, and values against that invoice.
The fictional China-to-US sandbox example is at
`/examples/fedex-cn-us-sandbox.html`.

In Mis envíos, FedEx tracking is refreshed manually per shipment and saved.
An unrecognized FedEx status is displayed as unknown, not as pending.
Previously saved pending results that do not identify their source status
require a fresh tracking query to distinguish them from unknown statuses.
Currently only the first tracking number is queried for multi-piece shipments.

A CB can have only one active, created, or unresolved FedEx
shipment per company. Definite FedEx rejections can be retried; timeouts and
ambiguous outcomes remain blocked until an authorized company administrator
verifies them in FedEx and records the resolution. Billing account numbers are
never stored in the shipment snapshot. Labels are validated as PDFs, stored in
the database, and served only to authorized members of the shipment's company.
An attempt stuck in `processing` cannot be resolved through the interface:
first investigate whether the request is still running and verify the outcome
with FedEx before carrying out any manual recovery.

Sending the label by email is a separate, user-confirmed action after shipment
creation; the backend attaches the stored label, not a file supplied by the
browser. It is also available on created shipments with stored labels in
Mis envíos, for authorized operators and company administrators. The entered
address receives the labels directly, including in sandbox. Configure the
backend SMTP sender with `EMAIL_HOST`, `EMAIL_PORT`,
`EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS`, and
`DEFAULT_FROM_EMAIL`. For Gmail, use a mailbox app password rather than its
normal sign-in password. Do not put these credentials in frontend or
`NEXT_PUBLIC_` variables.

Creation notifications are limited to FedEx sandbox. Set
`FEDEX_CREATION_NOTIFICATION_TEST_EMAIL` in the backend environment to one
authorized test inbox and configure SMTP as above. If a saved preference for
the CB selects "Envío ha sido creado", the system sends one test message to
that inbox only, listing the selected recipient categories; it never sends this
notification to the actual contacts. The message includes the CB, tracking
number, sender, recipient and service, but no labels. The selected categories
are captured when creation begins; save preference changes before creating.
No other notification events are sent yet. Existing shipments are not emailed
retroactively.

The shipment and labels are saved before attempting email. A missing or
invalid configuration, or an SMTP failure, leaves the shipment created and
the notice unconfirmed; retry it on the creation screen or in Mis envíos.
SMTP acceptance does not guarantee delivery, and an error or interrupted
request may still result in delivery. Check the test inbox before retrying to
avoid duplicates. An attempt marked "sending" may be retried after five
minutes only after checking the inbox. `EMAIL_TIMEOUT` defaults to 15 seconds.
The separate manual label email is not redirected to this test inbox; it sends
to the address explicitly entered for that action.
