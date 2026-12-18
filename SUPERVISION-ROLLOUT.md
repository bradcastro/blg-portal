# Group supervision rollout (Option A)

A supervised group stays under its registered leader in Groups. No leader IDs, group IDs, existing check-ins or ownership fields are changed. GroupAssignments is a separate table. Approved supervision lets a Partner Pastor report that group and lets their direct Hub Pastor see it, with no double counting. Pending or revoked links are not reportable.

Important: this is still an ID-only public portal, not authenticated identity. Anyone who guesses a leader ID can impersonate that leader under the existing design. To avoid a public request granting new cross-owner access, supervision changes require a one-time administrator review. Requests alone do not grant access. Do not share the Sheet publicly. Keep normal weekly attendance simple. Existing role and ReportsTo workflows are not redesigned here; review administrative access separately.

## Deploy the Apps Script first

1. Back up the existing Google Sheet and Apps Script code. Do not run the old setupAll() or clear any records.
2. Replace the existing copies of helper functions from apps-script-additions.js and apps-script-checkins.js (do not add duplicate definitions). Retain the existing main script and its other handlers (including mail, registration and transfer).
3. In the existing doGet switch, add:
```js
case 'getHubDashboard':
  return jsonResponse_(handleGetHubDashboard_(params.uid));
```
4. In the existing doPost switch, add:
```js
case 'requestGroupAssignment':
case 'requestGroupRemoval':
  return jsonResponse_(handleGroupAssignmentRequest_(body));
```
Use the actual parameter names and JSON response helper in the existing script (older versions use p and respond instead). Confirm the previously documented getHierarchy/getCheckinReport/getLeaderGroups/checkin/batchCheckin branches use the updated helpers. The main deployed Apps Script is not in this repo, so these integration steps must be checked against it.
5. Confirm registrySpreadsheet_ resolves the project's existing SHEET_ID or bound spreadsheet. Run setupGroupAssignments manually once. It creates only GroupAssignments if missing and checks its headers; existing tabs and data are untouched.
6. Deploy > Manage deployments > edit existing web app > new version, preserving current /exec URL and access settings.
7. Verify the new dashboard endpoint returns supervisionVersion: 1 for a known test leader; do not publish the new HTML until this succeeds.

## Recover locally saved assignments

After publishing the frontend, open Elijah's original device/browser and exact original website origin. Do not clear browser data or sign out using an older version's clear-data option. In Partner Pastor dashboard, choose Request sync of saved groups. This submits the saved IDs individually and keeps the original local backup. It is safe to retry; the server uses a locked, unique-by-supervisor-and-group request lookup.

In GroupAssignments, review the pending requests and verify each group ID & actual leader. Set Status to APPROVED for legitimate assignments. Use REVOKED to remove access; a removal request fills column E and does not revoke until reviewed. To restore a previously revoked request, an administrator can change the status back after verifying it. Do not edit Groups.Current Leader UID. Reload from both devices; verify the same groups appear in My Groups and bulk reporting. Existing ownership stays unchanged.

Hub Pastor dashboards now read the cloud hierarchy instead of local partner-pastor caches. The existing Partner Pastor self-link-to-Hub workflow remains; locally cached Hub pastor lists are not auto-promoted into reporting relationships. Ask the partner pastor to link their Hub ID or reconcile these relationships in the registry.

## Verification
- Test a pending supervision link: group must NOT be reportable by the requesting pastor.
- Approve on the Sheet, then reload in another browser: group must appear under the supervising pastor with its actual owner.
- Confirm the original group leader still sees and can report the group.
- Submit a test check-in in a test/copy spreadsheet; verify one record per actual group + meeting date.
- Revoke the link and confirm the supervisor loses access, while the owner does not.
- Check the monthly reports separately; no email functions or triggers changed here.
