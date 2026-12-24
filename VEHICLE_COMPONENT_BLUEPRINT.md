# Player Vehicle Exterior Component Blueprint

This document is the required modelling and review method for every player vehicle added to Arcaderacer. It applies to the Camaro correction and to all later models (Ferrari F40, Mustang GT, Bronco II, and any future additions).

## 1. Identify the exact vehicle before modelling

Record the exact model year, generation, trim, body style, and visible factory options. Use manufacturer brochures or heritage documentation first, then period road tests and clear reference photographs. Separate factory equipment from aftermarket additions. Select one coherent configuration before building: for example, hardtop versus T-top, spoiler versus no spoiler, and factory wheel design.

Do not start by placing decorative cubes. First write down what the vehicle is made of and how the main components meet.

## 2. Exterior component inventory

For each vehicle, explicitly inspect and account for every applicable item below. A component may be physically integrated into the body; it still needs to be identified and represented in the component map.

| Component | What must be established before construction |
|---|---|
| Main body shell | Overall silhouette, hood/bonnet, roofline, doors, fenders, quarter panels, wheel arches, beltline, and major crease transitions. |
| Front fascia and bumper | Whether the bumper is separate, body-colour integrated, rubber-faced, or part of the fascia; include lower air dam/splitter if present. |
| Grille and openings | Exact position, width, height, shape, slats, intakes, and how they fit between lamps and bumper. |
| Headlights | Number, shape, orientation, housing, lens, bezel, and whether flush-mounted, exposed, pop-up, or recessed. |
| Auxiliary front lights | Fog/driving lamps, indicators, side markers, and their correct positions. |
| Windshield | Glass outline, rake, curvature, surround, cowl connection, and A-pillar junctions. |
| Side glazing | Door glass, quarter glass, frames, beltline, window seals, and B-pillar structure. |
| Rear glazing | Rear window or hatch glass outline, rake, perimeter frame, side rails, lower sill, and adjoining quarter/sail panels. |
| Cabin/greenhouse structure | A/B/C pillars, roof rails, roof headers, hatch surround, and any body panels that close the space around the glass. Avoid an empty, see-through shell. |
| Roof | Hardtop, T-top, targa, convertible, or other exact configuration; represent its structural rails, cross-members, centre bar, and panels separately where appropriate. |
| Side mirrors | Housing, glass face, mounting stem/base, and body-colour or black finish. |
| Rear fascia and bumper | Integrated/separate construction, bumper line, valance, exhaust outlets, and licence-plate recess where applicable (do not add a real plate). |
| Taillights | Number and grouping, lens sections, housing, bezel, orientation, reverse/indicator/brake functions, and separation between assemblies. |
| Brake/stop lamp | Distinguish integrated third brake lamps from the regular rear lamp lenses; do not stack duplicate visible lamp surfaces. |
| Spoiler or wing | Confirm presence, profile, height, supports, mounting points, and any integrated stop lamp. |
| Wheels | One repeatable assembly for all four corners: wheel face, rim/barrel, spoke or cover pattern, hub, centre cap, and correct side orientation. |
| Tires | Consistent radius, width, sidewall, tread silhouette, and contact position across all four corners. |
| Wheel arches/fenders | Arch opening and lip alignment to tire radius, width, ride height, and body skin. |
| Surface trim/details | Handles, shut lines, mouldings, side stripes, vents/louvres, badges/decals only where allowed, and paint/black/chrome divisions. |
| Runtime anchors | Four wheel pivots, steering/spin nodes, driver-window bubble anchor, shadow, and jump reticle. |

## 3. Build order and adjacency rules

1. **Reference sheet:** gather front, front three-quarter, side, rear three-quarter, and rear/top views where available. Record which details are factory and which are optional.
2. **Proportion blockout:** establish overall length/width/height, wheelbase, track, wheel radius, roof height, front/rear overhang, and the forward axis before adding lamps or trim.
3. **Primary shell:** build the connected body silhouette and large surfaces. Check the nose, tail, roof, fenders and greenhouse from multiple views.
4. **Cabin closure:** build windshield, side glass, rear glass, roof, pillars and all surrounding painted panels. Every pane needs a coherent perimeter and a connected body edge; no unexplained open gaps or missing side framing.
5. **Fascias and lamps:** place backing/fascia surfaces first, then housings, bezels and lenses. Lenses should sit on the intended exterior plane. Rear lamp sections must be distinct and non-overlapping. A dynamic brake lamp must either reuse a correctly designed lens or be a genuinely separate lamp surface.
6. **Bumpers and aero:** model integrated versus separate bumper construction intentionally. Add front/rear air dams, skirts, spoilers and supports as distinct parts when the reference vehicle has them.
7. **Wheels and tires:** create one canonical wheel assembly and instantiate it consistently at all four pivots. Check that five-spoke or multi-spoke details, hub, rim, tyre width and arch clearance match on every wheel and both sides of the vehicle.
8. **Small details:** only after the large component relationships are right, add handles, creases, louvres, stripe divisions, trim and surface details.
9. **Component map:** name major meshes and expose references through `root.userData.externalComponents`. The map must reflect the actual mesh objects used in the scene, not inferred matches or generic flags.
10. **Regression and visual gate:** run geometry/component checks and inspect the live showcase from front, side, rear three-quarter, and rear. Automated bounds tests do not replace user visual approval.

## 4. Geometry and assembly requirements

- Scene convention remains metres-as-approximate-units, forward axis +Z, same root/body origin, and four independent wheel pivots.
- The player model remains visual-only until the separate vehicle-selection task. Do not alter shared driving physics or mode-specific gameplay.
- Keep the audited triangle ceiling of 4,497 triangles per model unless the project owner changes it.
- Reuse the established material types and per-model resource ownership conventions.
- Parts that meet at a seam should share matching boundaries or have an intentional overlap. Avoid floating pieces, visible see-through gaps, z-fighting, and surfaces that bury a required light or frame.
- Exterior glass must have a complete frame and meaningful cabin structure behind it. The model should not read as disconnected glass stickers.
- Each wheel should expose `pivot.userData.tire`, `front`, `wheelRadius`, and its component detail references. The four assemblies must be geometrically consistent.
- All added meshes must remain within the vehicle's declared dimensional envelope. Any geometry extending outside the declared length/width/height must be deliberate and included in that envelope.
- The driver bubble anchor must sit at the actual driver-side window for that body style.

## 5. Component-level test expectations

Add targeted assertions for each vehicle, where applicable:

- Main shell dimensions and complete overall bounds.
- Presence and paired counts of mirrors, lamps, side glass, roof rails/panels, rear window frames, sail/C-pillar panels, bumpers, spoiler supports, wheel arches, and four wheels.
- Headlamp lens plane relative to fascia/housing; no unintended recess.
- Rear tail-lamp lens boxes do not overlap one another or a duplicate brake lens.
- Rear hatch/screen has full side framing and adjacent opaque body structure.
- Roof option has the correct structural layout rather than a flat generic slab.
- Each wheel has the same spoke count/pattern, hub, rim and cap; front wheels steer and all tyres spin.
- Triangle budget, material-type budget, shadow footprint, ground offset, driver anchor, and unchanged physics values.

## 6. Required review gate

A vehicle is not accepted merely because CI passes. The live Garage Showcase must be inspected at the four key angles. The project owner confirms visual acceptance before work begins on the next model. A failed component is corrected in the current vehicle; it is not carried forward as a known defect.

## 7. Current 1987 Camaro IROC-Z component target

The current Camaro is being built as a Bright Red 1987 IROC-Z with the optional T-top configuration. The reference target includes:

- Low, broad third-generation F-body shell; long hood; sloping fastback hatch; broad rear quarters.
- Four flush-mounted rectangular headlamps, central grille, lower halogen fog lamps, integrated body-colour front fascia and black lower air dam.
- Raked windshield; framed door and quarter glass; separate T-top glass panels with painted outer rails and centre T-bar.
- Sloping rear hatch glass with two side reveal rails, upper/lower frame, painted rear sail panels and visible rear-cabin structure.
- Body-colour sport mirrors, hood louvres, lower ground effects and side accent treatment.
- Two separate black-backed tricolour tail-lamp assemblies; no duplicate overlay lens.
- Body-colour rear bumper/valance and rear spoiler with integrated high-mounted stop lamp.
- Four matching 16-inch five-spoke alloy wheels with consistent tyres, hubs, rims and arch lips.

Primary reference: [1987 Chevrolet Camaro brochure](https://xr793.com/wp-content/uploads/2017/07/1987-Chevrolet-Camaro.pdf). It identifies the quad rectangular headlamps, IROC-Z 16-inch aluminium wheels, body-colour ground-effects panels, halogen fog lamps, sport mirrors, rear spoiler with integral high-mounted stop lamp, and IROC-specific trim.


## 8. 1988 Ferrari F40 component target

The next model is a bright-red, early-production 1988 road-going F40, not an F40 LM or later race conversion. Keep its defining exterior forms distinct and connected:

- Low, broad wedge-shaped composite body with a very low, flat front clam and sharply tapered nose.
- Closed, flush pop-up headlamp covers with the lamps beneath them; separate lower fog lamps and front air openings.
- Low two-seat greenhouse: raked windshield, framed door glass, rear quarter glass, roof panel, A/B/C structure, and side mirrors.
- Deep side air intakes behind the doors, with visible dark recesses and red body lips.
- Rear engine cover and sloping rear screen with repeated horizontal louvres; distinct engine-cover ventilation slots.
- Full-width high fixed rear wing with two supports and endplates.
- Four separate round rear lamp lenses, two per side, above a dark rear grille and lower valance.
- Matching five-spoke wheel faces, with visibly wider rear tyres and wheel package.
- Bright red body, dark openings/trim, dark glazing, and restrained metallic wheel details.

The chosen early road-car reference uses the standard 1988 body rather than LM aero/bodywork. The FIA historic homologation file supplies period exterior photographs and identifies the F40; the Museum of Modern Art's Ferrari exhibition catalogue records the production-era dimensions and documents the functional rear wing. References: [FIA historic homologation file](https://historicdb.fia.com/sites/default/files/car_attachment/1601077201/homologation_form_number_293_group_b.pdf), [MoMA — Designed for Speed: Three Automobiles by Ferrari](https://assets.moma.org/documents/moma_catalogue_411_300063104.pdf).

The showcase model remains visual-only. It must use the established root/body convention, four independent wheel pivots, the shared wheel animation path, shadow, Bump & Jump reticle, driver-window anchor, actual-mesh component map, and the 4,497-triangle ceiling. Shared driving physics and mode behavior remain unchanged.

## 9. 1989 Ford Mustang GT 5.0 hatchback component target

The selected configuration is the 1989 model-year Fox-body Mustang GT 5.0, three-door hatchback, in Dark Gray Metallic with the factory titanium lower-body treatment. It is not an LX 5.0, convertible, Saleen, or later 1990–93 facelift.

- Low, long-hood Fox-body silhouette with squared shoulders, short rear deck/hatch and broad front/rear fenders.
- 1987–93 aero front nose with two flush halogen headlamp assemblies, amber corner markers, compact centre grille, GT front air dam and paired round Hella-style fog lamps.
- Framed windshield, door glass, flush rear quarter glass, hatch glass, roof panel, A/B/C pillars, roof rails and solid rear sail/quarter panels.
- Dual remote side mirrors and black/titanium bodyside protection.
- GT-specific flared rocker mouldings with integrated front/rear spats.
- Single hatchback rear spoiler with integrated high-mounted stop lamp.
- Wraparound tri-colour taillamp assemblies with the 1989 GT louvered overlays; keep red, amber and reverse lens sections separate and visible beneath the slats.
- Four consistent factory-style 16-spoke cast-aluminum turbine wheels with matching tyres, hubs, rims and wheel arches.
- Dark Gray Metallic upper body, titanium lower aero/rocker treatment, dark glazing and trim, metallic wheel faces.

Factory reference: [1989 Ford Mustang sales brochure](https://xr793.com/wp-content/uploads/2016/10/1989-Ford-Mustang.pdf). The GT equipment list identifies flush aerodynamic halogen headlamps, round Hella fog lamps, GT front air dam, flared rocker mouldings with spats, louvered wraparound taillamps, 16-spoke cast-aluminum wheels, and the hatchback wing with integrated stop lamp. The brochure's GT page shows the hatchback and the 5.0-litre High Output V8. Use the hatchback illustration/photos as the visual target, not the convertible.

The showcase model is visual-only. Preserve the root/body convention, four independent wheel pivots, shared wheel animation, shadow, Bump & Jump reticle, driver-window anchor, actual-mesh component map, and 4,497-triangle ceiling. Do not change shared physics, collision tuning, cup mode, or any other game mode.


## 10. 1989 Ford Bronco II Eddie Bauer 4×4 component target

The selected configuration is a 1989 Bronco II Eddie Bauer 4×4 in the factory two-tone Cabernet Red and Light Sandalwood treatment. It is the 1989 aerodynamic-front-end body, not an earlier 1984–88 nose or the XL Sport trim.

Factory proportion targets from the 1989 brochure:

- 94.0-inch wheelbase (2.388 m), 161.9-inch overall length (4.112 m), 68.0-inch body width (1.727 m), and 70.4-inch 4WD overall height (1.788 m).
- Front/rear tread: 56.7/56.9 inches (1.440/1.445 m). Standard P205/75R15 tyre diameter is approximately 27.1 inches (0.688 m).
- Keep the compact, upright two-door proportions: the lower doors and rear quarters must remain substantial below the glass; do not cut the wheel arches far above the tyre; the roof must retain the full-height SUV profile.
- 1989 aero front fascia with paired modest rectangular headlamps in bright surrounds, central bright grille with horizontal/vertical bars and oval emblem, amber indicators, and bright wraparound bumper with a black rub strip.
- Closed two-door greenhouse with raked windshield, one main door pane per side, rear privacy quarter glass, solid A/B/C pillars, painted roof, roof-side rails, and a framed upright rear window. Keep glass subordinate to the body side, with a substantial rear C-pillar and full lower door panels. Do not add the optional flip-open lower rear glass.
- Bright low-mounted western swingaway mirrors on distinct mounting stems.
- Cabernet Red upper body, shaped Light Sandalwood lower side treatment, and two narrow Eddie Bauer accent stripes on each side. The accent follows the mid-bodyside chamfer; the lower panels wrap closely around the correct tyre-sized wheel openings.
- Rear liftgate with separate lower panel, vertical red/amber/clear rear lamp sections, bright rear step bumper, and the outside swingaway spare carrier with its cargo cover and visible hinge/bracing.
- Rear window defroster lines and a separate rear wiper arm/blade.
- Four consistent five-spoke 15×6 cast-aluminium wheel faces, five-lug hubs, P205/75R15 all-season tyres and outlined white-letter sidewall treatment. Wheel track must follow the 56.7/56.9-inch factory tread, not a wide sport-truck stance.
- No optional roof rack, XL Sport fog lamps, or XL Sport brush/grille guard.

Primary reference: [1989 Ford Bronco II sales brochure](https://autocatalogarchive.com/wp-content/uploads/2016/08/Ford-Bronco-II-1989.pdf). The brochure identifies the Eddie Bauer two-tone paint and dual stripes, outlined white-letter all-season tyres, cast-aluminium wheels, privacy rear-quarter glass, bright low-mount western swingaway mirrors, outside swingaway spare carrier with cover, and rear-window wiper/washer/defroster. Its dimensions page supplies the factory wheelbase, body width, tread, length and 4WD height, with front/rear/side orthographic drawings. The selected build omits separately listed options and XL Sport-only equipment.

The showcase model is visual-only. Preserve the root/body convention, four independent wheel pivots, shared wheel animation, shadow, Bump & Jump reticle, driver-window anchor, actual-mesh component map, owned-resource disposal, and 4,497-triangle ceiling. Do not change shared physics, collision tuning, cup mode, or any other game mode.
