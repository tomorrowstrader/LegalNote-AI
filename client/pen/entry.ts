// The NeoLAB pen bundle. Built on its own (scripts/build-pen.mjs) and served only to accounts
// allowed to test the pen (GET /api/pen/sdk.js), never as part of the app's public bundle.
// Imports PenHelper directly so NoteServer and its Firebase fallback are never loaded.
import PenHelper from "../../vendor/neolab-web-sdk2/src/PenCotroller/PenHelper";
import PenMessageType from "../../vendor/neolab-web-sdk2/src/API/PenMessageType";

export { PenHelper, PenMessageType };
