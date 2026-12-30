# ArcadeRacer — Predictive Traffic Navigation and Collision Avoidance

## Status
- Working branch: `feature/npc-traffic-trajectory-awareness`
- Base: `main`
- Scope: ordinary racing opponents and civilian traffic in Cup and Endless.
- Bump & Jump remains isolated.

## Player-facing objectives
1. Opponents anticipate nearby traffic lane changes and re-evaluate before the new path creates a collision.
2. Opponents remain aware of vehicles alongside them for the duration of a maneuver.
3. Player lane changes do not pull an opponent's defensive target line from side to side.
4. Opponents prefer a safe alternate corridor over unnecessary braking, but still brake when no viable evasive path exists.

## Repository diagnosis
- The shared planner predicted obstacle lateral movement from the current filtered steering command and lateral velocity, but did not explicitly consume the obstacle driver's committed `targetOffset`.
- Candidate corridor discovery only sampled the first four forecast frames, although the final candidate trajectory was checked against the full horizon.
- The driver normally replanned on its 10 Hz timer. A nearby lane-changing vehicle could create a new conflict between scheduled plans.
- Defensive positioning calculated its target directly from the faster challenger's lateral coordinate. This could make the opponent mirror the player's lane changes instead of preserving its own line.
- Cup and Endless already share the planner and route-relative lateral coordinates. Cup racer state is exposed through a frozen pre-movement snapshot; traffic also publishes shared intent snapshots.

## External research and applicability

### Forza Motorsport — Turn 10, April 2025
Turn 10 described replacing rigid single-line behavior with a multi-line AI foundation that blends between available racing lines in traffic. The studio specifically connected this to side-by-side behavior, passing, situational awareness, and avoiding awkward merges back to the ideal line.
- Public source: https://forza.net/news/forza-motorsport-drivatar-changes

### Midtown Madness 2 / Midnight Club — original AI programmer article, Game Developer, 2001
Joe Azdima described an opponent planner that creates alternative routes around each obstacle, evaluates the route tree, and chooses a route that is unblocked, stays on the road, and minimizes unnecessary steering. The article also describes traffic lane-change splines and collision checks against both lanes while a vehicle is transitioning.
- Public source: https://www.gamedeveloper.com/programming/ai-madness-using-ai-to-bring-open-city-racing-to-life

### Multi-vehicle autonomous racing research, 2025
An open-access study demonstrated prediction of multiple opponents' trajectories and candidate-path generation in road-relative coordinates in a nine-vehicle racing scenario. It supports the feasibility of multi-agent trajectory reasoning without implying that ArcadeRacer needs the study's sensor stack or optimization solver.
- Public source: https://www.sciencedirect.com/science/article/pii/S2215098625002198

## Implementation increment
- Obstacle prediction now follows the vehicle's committed target offset using the same damped steering and lateral-velocity response used by the game's Physics system. This lets an opponent anticipate a lane change before the vehicle has physically moved far into the new lane.
- Cup racing-opponent snapshots and Cup/Endless traffic snapshots now include committed target offset and steering response, preserving consistent pre-movement intent across planning order.
- Candidate corridor discovery now includes all forecast frames, not only the first four, while every selected trajectory remains checked against the full swept collision horizon.
- Defensive pressure now reinforces the opponent's own road-relative preferred line. The player remains a predicted obstacle for collision avoidance, but the opponent no longer mirrors the player's lateral position as its defensive target.
- Added an event-triggered replan when a nearby vehicle's committed lateral movement approaches the opponent's current corridor. A short cooldown caps this urgent path at approximately 16.7 Hz rather than invoking the full planner every simulation frame.
- Urgent hazard checks avoid allocating a combined traffic/racer array each frame.
- Future lateral projections advance incrementally between forecast samples, avoiding repeated integration from time zero while preserving the same short-step physics model.
- No changes to player controls, scoring, elimination, race pacing, RoadPatternEngine, route-spine generation, Cloudflare, or Bump & Jump behavior.

## Validation results
<badge color="success">All automated checks passed</badge>

Validated code commit: `0d07a3a9ddb607dd67ee60be527b942df2d57035`.
- Source validation run `52861010590`: JavaScript syntax, local imports, and full `npm test` suite passed.
- App/game validation run `52861025752`: dependency install, syntax, full game/app regression suite, real-browser Cup/Endless/Bump & Jump smoke test, and asset-lifecycle baseline passed.
- The NPC-specific suite includes committed lane-change prediction, side-by-side lane-change avoidance, player-lateral independence, and urgent replanning.
- No AI gameplay simulation was used as a substitute for player testing.

## Remaining acceptance test
Human gameplay validation is still required for abrupt traffic lane changes, side-by-side traffic, and player feints. Automated tests validate controlled planner outcomes, not realistic driving quality.

## Known boundaries
- The predictor assumes nearby vehicles continue following their current committed lateral target and approximately maintain current longitudinal speed over the short forecast. Sudden unannounced steering changes and large speed changes remain uncertain; the urgent replan path and repeated forecast updates reduce but do not eliminate that uncertainty.
- The implementation is a lightweight receding-horizon candidate planner, not a full MPC solver or a reproduction of proprietary Forza technology.
