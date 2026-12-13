# NeoLAB WEB-SDK2.0 (vendored, unmodified)

- Source: https://github.com/NeoSmartpen/WEB-SDK2.0, commit 31e649a58311df0380f4bb68290b9196711426ba
- Licence: GPL-3.0 (LICENSE.txt). A commercial permission from NeoLAB is in draft and NOT signed.
- Not modified. Only `src/` and the licence are copied.

How LegalNote uses it, while the permission is unsigned:
- Built on its own by `scripts/build-pen.mjs` into `dist/pen/neolab-pen.js`. It is never part of the app's public bundle.
- Served only by `GET /api/pen/sdk.js`, which is open only to accounts allowed to test the pen (the LegalNote admin, plus `PEN_TEST_USER_IDS`, by user id or sign-in email). It goes only to named testers, free of charge, never to a client firm as part of the paid service.
- Only `PenHelper` and `PenMessageType` are imported, so `NoteServer` (and its Firebase use) is never loaded.
- Checked 4 Dec 2026: the built file makes no outside network calls. The one `fetch` in `PUIController` runs only when given a URL, and LegalNote passes the built-in paper layouts instead.

Before any client firm uses the pen: the NeoLAB permission must be signed. See LegalNote HQ.
