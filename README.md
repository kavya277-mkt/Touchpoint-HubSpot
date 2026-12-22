# Touchpoint • HubSpot edition

Standalone local application by Kavya Pandey-Tiwari. No installation, dependencies, account connection or login for the synthetic demo. No other project is used.

## Start on this Mac

In Terminal run

```sh
cd ~/Documents/Skydive/Touchpoint-HubSpot
/Applications/ChatGPT.app/Contents/Resources/node server.cjs
```

Open the printed http://127.0.0.1 address including its random port. Keep Terminal running. Use Stop & clear to cancel and remove the current dataset, then Control-C in Terminal to stop the server. Reload starts the synthetic demo again. Opening index.html directly will not work. Tested with Node 24.24.0 and Chrome.

The default server refuses external reads. For a future, separately authorized read only, launch with the following command in the same folder.

```sh
/Applications/ChatGPT.app/Contents/Resources/node server.cjs --enable-read
```

This also starts with synthetic data. Use Read settings & access to choose a small date range and fetch lookback. Only an explicitly confirmed Read HubSpot once sends a request using an existing, authorized bearer token supplied locally. Never supply secrets through command arguments, chat, files or source control. No grant flow, refresh, write permissions, scraping, automatic sync or token persistence. If access is denied, stop. Use only authorized HubSpot reports or approved exports for separate analysis. The demo is no substitute for missing observations. This app has no file importer.

## Official API contract reviewed

The [Events guide](https://developers.hubspot.com/docs/api-reference/latest/events/guide) lists Marketing Hub Professional and business-intelligence. This is documented API availability, not evidence of access or coverage in Aiprise's portal. For this workflow the read scope set is `business-intelligence`, `crm.objects.deals.read` and `crm.objects.contacts.read`. The two CRM scopes cover the deal and contact sides of the association. We have not tested whether a smaller set works for any account. No contact profile endpoint is called.

Only https://api.hubapi.com is used. Paths are pinned to 2026-09.

- [Deal search](https://developers.hubspot.com/docs/api-reference/latest/crm/objects/deals/search-deals) uses POST /crm/objects/2026-09/deals/search for a read-only search by createdate, requesting createdate, amount and deal_currency_code. [CRM search limits](https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm) include 5 requests per second per account, 200 records per page and 10,000 results per query. We request 100 per page.
- [Association read](https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/get-associations) uses GET /crm/objects/2026-09/deals/{id}/associations/contacts. We request 100 per page, below the documented 500 maximum. The [association guide](https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide) lists Professional limits of 150 per 10 seconds and 500,000 per day. Other integrations can consume quotas.
- [Occurrences](https://developers.hubspot.com/docs/api-reference/latest/events/retrieve-events/get-events) uses GET /events/event-occurrences/2026-09 for objectType 0-1 and one objectId at a time. We request 50 per page, a local choice. Only hs_visit_source and hs_utm_campaign are requested as properties. No contact names, addresses, URLs, page titles or email content requested. No type filter means other returned types can be reviewed too. GET /events/event-occurrences/2026-09/event-types is deliberately unused because the catalog also includes inaccessible types.

Every path follows paging.next.after, ignoring supplied links. Repeated cursors, malformed pages, conflicting duplicates, hard caps, timeouts and failed API requests withhold results. Sequential reads wait 260 ms between calls. HTTP 429 retries twice with bounded Retry-After or backoff. Long waits over 30 seconds stop the run. Local caps are 200 deal rows, 300 contacts, 5,000 rows per individual association or occurrence query, 20,000 retained occurrences, 600 requests, 20 seconds per request and five minutes overall. Reduce the range for large cohorts. Search indexing, backfills, concurrent edits and pagination can affect results. Reads are not a transactional snapshot.

## Interpretation

- Choose 1–31 inclusive UTC creation dates. The query uses midnight at the start through but excluding midnight after the final day. No stage restriction. No closed-won or lifecycle-stage inference. The anchor is the deal's recorded creation time. Select 1–90 days of history at fetch time and shorten locally. Each deal includes events from creation minus N × 24 hours inclusive until strictly before creation. The remote lower bound is padded by 1 ms and rechecked locally. Timestamp ties sort by event ID. The demo has a fixed April 2026 cohort and 30-day maximum.
- Associations are current at read time, regardless of role. Historical link times are unknown. Contacts added later can contribute retrospectively and removed contacts can be absent. Deduplicate deal IDs and deal/contact pairs. Pool all associated contacts within each deal. Query each distinct contact once across its combined time span. Require returned object type and ID to match. Deduplicate by occurrence ID. Distinct events with identical times remain distinct. Shared contacts may contribute the same occurrence once to each qualifying deal. Diagnostics show reuse. No anonymous matching, deal creation touch or session reconstruction.
- Only observed types can be selected. e_visited_page defaults on. Other returned types, potentially including sequence activity, custom or app events, default off. The fixture illustrates an optional subscription-status occurrence. A preference change may have no marketing significance. The [subscription migration guide](https://developers.hubspot.com/docs/api-reference/legacy/communication-preferences/migration-guide) documents such events. Marketing email opens, clicks and bounces are outside the Events API. Catalog presence and empty results cannot establish availability or absence. Events can arrive late without a guaranteed limit. No unobserved type is presumed supported.
- Channel starts as recorded visit source. Map exact labels, then apply. Equal labels merge. Missing source remains Unknown and receives its share. Event type and UTM campaign never manufacture a channel. UTM source and medium are not requested. No referrer inference. Counts of excluded or missing rows are diagnostics on the loaded subset only. Invalid rows are flagged and excluded. Deals with no selected observations remain unattributed. Numbers on remaining deals describe observed credit only. Unknown full coverage cannot be quantified.
- Compare first, last, linear, seven-day half-life decay and U-shaped. The latter uses 40% per endpoint and divides 20% among interior touches, splitting evenly for fewer than three. Every eligible deal contributes one count. Amount credit uses the same weights on current amount, not realized or historical revenue. Unknown amount or currency leaves count credit intact and affected value cells unknown. Mixed known currencies suppress value comparisons. No conversion. Known-subset amounts exclude missing values. Display rounding can cause small differences. These descriptive models are non-causal.
- Expand Deal paths to audit local labels, time, source, campaign, type and percentage shares. Aggregate report explicitly downloads JSON for the selected metric with channel labels, model pair, range and diagnostics. No paths, original IDs, tokens or campaigns. Treat small groups, user-defined labels and downloads as confidential.

## Security and verification

The server binds only IPv4 loopback with an ephemeral port. Exact Host and Origin checks, same-origin request metadata checks, a per-process anti-CSRF nonce, JSON-only actions, no CORS, no-store responses, frame denial and a restrictive browser policy protect the local interface. The server disallows redirects and accepts no user-specified API destinations. Only one external run at a time. Errors are sanitized. No request or record logs. IDs are replaced with temporary ordinal labels before returning data to the browser. Data and tokens are held in process or tab memory only. Stop & clear aborts active work and drops references. It cannot retract sent requests or erase browser downloads. Garbage collection does not guarantee secure memory erasure. Use a trusted single-user machine and browser without recording extensions, debugging, proxies, password saving or network sharing. Local software with machine access is outside this protection.

Run `/Applications/ChatGPT.app/Contents/Resources/node --test test.cjs` here. Nine automated tests passed with synthetic data, including three cursor chains, date boundaries, errors, empty data, multi-deal and multi-contact paths, duplicate handling, unknowns, conservation and loopback checks. Chrome at 1440 × 900 and 375 × 900 passed model, lookback, mapping, type selection, audit, export, cancellation and clearing tests using an injected mock. No HubSpot API call or credential was used. Real account entitlements, field availability, response variations, actual quotas, large cohorts, other browsers, physical devices and assistive technologies remain untested.
