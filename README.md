# Relay

**Clarity when it matters most.**

**Live demo: <https://anistreplase.github.io/relay/>**

Relay is an interactive prototype of a web-based information system that helps barangay and city disaster-response personnel in Iligan City keep accurate, updated, and accessible records of residents who may need extra assistance before and during disasters. Purok officers gather household details, barangay officials verify them, and verified records are used to prepare for hazards, plan outreach, and track evacuation, even when the internet is down.

This repository is the working prototype for our Software Requirements Specification (SRS) in **ISY108 Requirements Engineering** (Section IS2A.1, Group 2).

> **This is a prototype.** There is no backend and no real authentication. All households, residents, and figures are fictional sample data. Never enter real personal information.

---

## Features

| Page | What it does |
|---|---|
| **Sign in** (`index.html`) | Simulated sign-in with a work email. SSO is a placeholder. |
| **Overview** (`dashboard.html`) | Household totals, verification status, work queue, and a CSV summary export. |
| **Household records** (`records.html`) | Searchable, filterable directory of households. Review, edit, or delete a record, resolve duplicates, and import existing records. |
| **Add household** (`add-household.html`) | Registration form with household members and assistance needs. Checks for missing required fields and possible duplicates, then saves the record as **Unverified**. |
| **Verification queue** (`verify.html`, `review.html`) | A barangay official reviews each record and marks it **Verified**, **Needs Correction**, or **Unable to Verify**, with remarks. |
| **Preparedness & offline** (`preparedness.html`) | Affected-area map, priority list, and offline package for a forecast hazard. |
| **Evacuation tracking** (`evacuation.html`) | Per-household status: **At Home**, **Pre-emptively Evacuated**, **In Evacuation Center**, **Assisted**, or **Unaccounted For**. Updates are queued while offline. |
| **Revalidation** (`revalidation.html`) | Records due for re-validation and post-event follow-up. |
| **Reports & exports** (`reports.html`) | Disaster report with CSV export. |
| **Manage users** (`users.html`) | Admin only. Add, edit, and deactivate accounts and assign each a role and barangay or purok. |
| **Settings** and **Help** | Account, reminders, session controls, and help. |

Other behaviours:

- **Duplicate detection and resolution.** Possible duplicates are compared side by side. You can merge them, keep both, mark them not a duplicate, or flag them for validation.
- **Import.** Upload a CSV or JSON file, preview it for missing fields and possible duplicates, and save the records as Unverified with their source tagged.
- **Offline mode.** When the browser goes offline, changes are saved locally and a banner shows how many are pending.
- **Audit and history.** Record history and an audit log are kept for edits, duplicate decisions, and imports.

---

## Roles and access

The prototype has three roles. The role is chosen from the email you sign in with.

| Role | Sign in with an email containing | Workspace | Can open |
|---|---|---|---|
| **Admin** (City DRRM) | `admin` or `citydrrm` | City-Wide Administration, and can switch to any barangay | All pages, including **Manage users** |
| **Barangay Official** | any other email | Their own barangay only | Overview, Household records, Verification queue, Preparedness & offline, Evacuation tracking, Revalidation, Reports & exports |
| **Purok Officer** | `purok` | Their own barangay only | Household records and Revalidation |

The barangay is taken from the email: `sanmiguel` (or `san miguel`), `tibanga`, or `saray`. If none matches, the workspace defaults to Barangay San Miguel.

### Demo accounts

**Any password works.** Only the email decides the role and workspace.

| Email | Role | Barangay |
|---|---|---|
| `official@sanmiguel.gov.ph` | Barangay Official | San Miguel |
| `purok@sanmiguel.gov.ph` | Purok Officer | San Miguel |
| `official@tibanga.gov.ph` | Barangay Official | Tibanga |
| `purok@tibanga.gov.ph` | Purok Officer | Tibanga |
| `official@saray.gov.ph` | Barangay Official | Saray |
| `purok@saray.gov.ph` | Purok Officer | Saray |
| `admin@relay.gov.ph` (or any email with `admin` or `citydrrm`) | Admin | City-wide |

---

## Using Relay

Relay is plain HTML, CSS, and JavaScript, so there is nothing to install or build. Open the live site at <https://anistreplase.github.io/relay/> and sign in with one of the demo accounts above. To view it locally, open `index.html` in a modern browser.

The map on the Preparedness page loads Leaflet from `unpkg.com` and map tiles from OpenStreetMap, so it needs an internet connection. The rest of the prototype works without one.

---

## Project structure

```
relay/
├── index.html          Sign in
├── dashboard.html      Overview
├── records.html        Household records
├── add-household.html  Add household
├── verify.html         Verification queue
├── review.html         Review a household record
├── preparedness.html   Preparedness & offline
├── evacuation.html     Evacuation tracking
├── revalidation.html   Revalidation & post-event
├── reports.html        Reports & exports
├── users.html          Manage users (Admin)
├── settings.html       Settings
├── help.html           Help & support
├── css/style.css       Shared styles
└── js/
    ├── app.js          Shared logic: sign-in, roles, sidebar, search, duplicates,
    │                   import/export, offline queue, notifications
    └── database.js     Fictional sample households
```

## How data is stored

Everything is stored in the browser (`localStorage` and `sessionStorage`), so each browser keeps its own copy and nothing is sent to a server. This includes the signed-in user, added or merged households, record statuses, the offline queue, record history, audit logs, import batches, and the user list.

To reset the prototype to its starting state, clear this site's data in your browser (in most browsers: developer tools, **Application**, **Clear site data**).

## Limitations

- Sign-in is simulated. No password is checked, and SSO is a placeholder.
- There is no database or server, so data is not shared between users or devices.
- Offline mode relies on the browser's online/offline status and a local queue. It does not do real synchronization.
- The prototype implements three of the six roles in the SRS (Admin, Barangay Official, Purok Officer). Barangay Encoder, City Responder, and Partner Agency Staff are not separate roles here.
- Text-message reminders are not sent.
- All data is sample data for three barangays: San Miguel, Tibanga, and Saray.

## Built with

- HTML, CSS, and vanilla JavaScript
- [Leaflet](https://leafletjs.com/) 1.9.4 with OpenStreetMap tiles for the map

## Team

Group 2, IS2A.1, ISY108 Requirements Engineering. Instructor: Jerina Jean M. Ecleo.

- Kaye Abitona
- Hans Ashleigh Heredia
- Prince Antoun Suarez
- Jeremiah Galvez
