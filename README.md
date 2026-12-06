# AURELIA Residences: interactive 3D tower

A luxury real-estate landing page in which the building is the interface:

1. **Tower view**: a sunset tower on the Gulf with a marina, palms and a hazy skyline. Move the mouse along the tower, scroll, or use the arrow keys to light up a floor. The glass panel shows the level, unit type and size.
2. **Fly-in**: select a floor (click it or press *Enter level N*) and the camera flies up to that floor and through the glass.
3. **Apartment tour**: walk between *Living*, *Dining*, *Terrace view* and *Master bath*, and drag to look around. *Back to tower* (or `Esc`) pulls the camera back out.
4. **Register interest**: a lead form for the selected level.

Everything is procedural in three.js (geometry, sky, sea and textures), so there are no 3D models or photos to load.

## Run locally

The page uses ES modules, so serve it over HTTP instead of opening the file directly:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

It can be hosted as a static site on Vercel, Netlify or GitHub Pages without a build step.

## Files

| Path | What it is |
| --- | --- |
| `index.html` | Page markup and UI overlays |
| `css/style.css` | Glass UI, intro, modal and mobile layout |
| `js/main.js` | Scene, tower, interior, camera transitions and interaction |
| `vendor/` | three.js r170 (MIT) and `RoomEnvironment` |

## Customising

At the top of `js/main.js`:

- `FLOORS`, `FLOOR_H`: number of floors and the height of each floor
- `UNITS(level)`: unit type and description shown for each level
- `TOWER_A`, `TOWER_B`: footprint of the tower
- `ROOMS`: camera stops for the apartment tour

To change the brand name, edit `AURELIA` in `index.html`.

The *Register interest* form saves to the browser's `localStorage` only. Connect it to your CRM, email service or backend in the `leadForm` submit handler in `js/main.js`.
