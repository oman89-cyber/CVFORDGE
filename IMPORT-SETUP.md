# CVForge document import

## Run on Windows

Extract the ZIP into a new folder. Open PowerShell in the folder containing package.json. Use a current Node.js 22 LTS patch release (22.13 or later).

```powershell
npm.cmd ci
npm.cmd run dev
```

Open the local URL printed by Vite, choose **Import Documents**, then **Local Deterministic Engine**. For a quick check, upload `tests/fixtures/import-contact.pdf` or `import-contact.docx`. In the review, verify the three distinct contact fields, the Study Planner project and the empty summary. Apply to the editor and refresh. The same values should persist. The PNG fixture exercises English OCR. A change to the review's file list rebuilds it from the selected originals, so select all files before editing fields.

## Enable Gemini locally

The server uses the project's existing Gemini model. The office project owner must configure GEMINI_API_KEY privately in functions/.secret.local for the emulator. Keep the key out of the frontend. From the project root in a second PowerShell window, run:

```powershell
npm.cmd --prefix functions ci
npm.cmd --prefix functions run build
npx.cmd --yes firebase-tools emulators:start --only functions --project demo-cvforge-local
```

Use the frontend on localhost:5173 and choose **AI Understanding**. AI mode sends the selected documents to the configured backend and Gemini. The review displays which engine supplied the data. A deployed build needs VITE_GEMINI_ENDPOINT_URL set to the deployed HTTPS function at frontend build time and the frontend origin allowed by the function. In a production build with no endpoint, import uses local parsing.

## Checks

```powershell
npm.cmd run test:import
npm.cmd test
npm.cmd run test:stage2a
npm.cmd run test:stage2c
npm.cmd run test:stage3b
npm.cmd run test:stage3d
npm.cmd run lint
npm.cmd run build
npm.cmd --prefix functions run build
```

The regression cases cover joined contact lines, demo data in empty fields, sample-dependent fabricated experience, summary verification, unsupported grade recovery, and a mixed readable/unreadable batch. Browser checks used synthetic PDF, DOCX and PNG inputs. Live Gemini output on the original office documents is unverified. A scan can still contain ambiguous text. Compare academic fields with the original image before approving the CV.

Previously saved CVs may already contain demo text. Re-import the original files into a fresh draft to check that case.
