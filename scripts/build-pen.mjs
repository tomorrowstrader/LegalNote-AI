// Builds the NeoLAB pen bundle (client/pen/entry.ts + vendor/neolab-web-sdk2, unmodified) into
// dist/pen/neolab-pen.js. That file is served only to accounts allowed to test the pen
// (server/penRoutes.ts), never from the public assets folder.
import * as esbuild from "esbuild";
import { pathToFileURL } from "node:url";

export const PEN_BUILD = {
  entryPoints: ["client/pen/entry.ts"],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2020",
  minify: true,
  legalComments: "eof",
  loader: { ".nproj": "text" },
  logLevel: "error",
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await esbuild.build({ ...PEN_BUILD, outfile: "dist/pen/neolab-pen.js" });
  console.log("Built dist/pen/neolab-pen.js");
}
