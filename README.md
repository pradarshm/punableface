# The Most Punchable Face

A bold, comic-book boxing face-off web game built with vanilla HTML, CSS, SVG, JavaScript, and the Web Audio API (zero build step, zero external dependencies).

## Quick Start

Open `index.html` directly in your browser, or serve the folder locally:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.

## Adding Your Exact Images

No stock photos or AI-generated faces are bundled. Add your 3 left faces and 1 fixed right cartoon PNG in either of two ways:

1. **In the browser (fastest):**
   - Click the small **Owner** lock button in the bottom-right corner.
   - Enter the default owner PIN: **`1234`** (you can change it inside the modal).
   - Switch to the **Corner Images** tab and upload **Face 1**, **Face 2**, **Face 3** (Left Corner) and your fixed cartoon PNG (Right Corner).
   - Images persist permanently in IndexedDB.

2. **Via `assets/` folder (best for hosting/deploying):**
   - Copy your files into `assets/`.
   - Uncomment and match the filenames in `assets/manifest.js`.

## Owner-Only Reset

Click the small **Owner** lock button in the bottom-right corner, enter the owner PIN (default `1234`), and click **Reset Fight** to zero both hit counters and start a fresh bout.

- To change the default PIN in code, edit `DEFAULT_OWNER_PIN` at the top of `app.js`.
- Note: Client-side PIN checks prevent casual/accidental resets by visitors. For a public multi-user leaderboard with real authentication and shared global counts, pair the `ScoreStore` helper in `app.js` with a backend database/API.

## Controls

- **Click / Tap** either face card to punch it.
- Rapid repeated clicks alternate left and right gloves like a one-two boxing combo.
- **Keyboard:** `A` / `←` punches the left face; `D` / `→` punches the right face.
- **Sound toggle:** Speaker icon in the top scoreboard bar.
