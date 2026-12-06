# AURELIA Residences: interactive 3D tower

A luxury real-estate sales site in which the building itself is the interface. You can pick a floor and a home, check its live status and price, and step inside it to see the real view from that side of the tower.

## What it does

**Tower and site**
- Physically based rendering: a three.js sky, reflective sea, soft shadows, tone mapping, bloom, film grain, and ambient occlusion indoors
- An island site with a pool, palms, marina yachts, promenade lights and a city skyline
- **Day / Sunset / Night** lighting. At night, windows, street lamps, the city and the stars light up.

**Choosing a home**
- 24 floors with 4 homes per floor; floors 22–23 hold sky villas and floor 24 is the penthouse
- Each home has a type, bedrooms, area, terrace, view, price and status (available, reserved or sold)
- Price logic: base price per m² × view premium × floor premium, plus a service-charge estimate
- A floor plan of the selected level, with each home coloured by status; the camera turns to the side that home faces
- **Find a home** filters by bedrooms, view, budget and availability. Matching floors glow gold on the tower.
- **Shortlist** (saved in the browser), share links (`#unit=18B` opens that home directly) and a currency switch (AED / USD / INR)
- **Payment plan**: construction-linked milestones, DLD fee and a mortgage EMI calculator

**3D tour**
- The camera flies around the tower to the home, then through its glass into the furnished apartment
- The apartment sits inside the real tower, so the view from every window is the real view from that floor and side
- Rooms: living, kitchen and dining, master suite with tub, master bath, bedroom 2 or study (depending on the unit) and terrace
- Click a room or the minimap, or click the floor to walk there; drag to look around
- Hotspots show finish and fixture details
- Real-scale procedural materials: walnut, oak, travertine, Calacatta marble, onyx, linen, leather and brass

**Enquiry**: the form for one home or the whole shortlist saves to `localStorage` (`aurelia-leads`). Connect it to your CRM in the `leadForm` handler in `js/main.js`.

Keyboard shortcuts:
- `↑` / `↓` change the floor and `←` / `→` change the home
- `Enter` starts the tour, `1`–`6` jump to rooms, and `Esc` goes back

## Run locally

```bash
python3 -m http.server 8000
```

Open http://localhost:8000 (add `?q=low` for the low-quality mode). It is a static site with no build step and deploys as-is to Vercel, Netlify or GitHub Pages.

## Files

| Path | What it is |
| --- | --- |
| `index.html` | Page markup, panels and modals |
| `css/style.css` | Glass UI and the mobile layout |
| `js/main.js` | Renderer, post-processing, camera flights, input, frame loop |
| `js/world.js` | Sky, sea, tower, site, city, lighting presets |
| `js/interior.js` | The furnished apartment, its lights, rooms and hotspots |
| `js/textures.js` | Procedural, tileable material textures |
| `js/data.js` | Units, prices, views, filters, payment plan, shortlist |
| `js/ui.js` | Floor plan, unit card, filters, modals, tour HUD |
| `vendor/` | three.js r170 and addons (MIT) |

## Customising

Change the inventory and pricing in `js/data.js`:
- `FLOORS` sets the number of floors
- `PRICE_PER_M2`, `FLOOR_PREMIUM` and `VIEWS` set the pricing
- the unit-type table sets the homes per floor

Change the room camera stops in `ROOMS` in `js/interior.js`. Statuses are generated from a fixed seed; replace them with your live inventory feed.
