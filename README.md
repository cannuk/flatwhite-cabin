# Flatwhite Cabin

[Flatwhite](https://github.com/flatwhiteflow/flatwhite-ha) by Fabio Petriccione, a Liquid Glass dashboard for Home Assistant, with extra cards for a place that runs on its own water. Based on Flatwhite 1.5.2; everything it does works the same here, so see [its README](https://github.com/flatwhiteflow/flatwhite-ha#readme) for the rest.

**Install this or the original, not both.** They define the same `custom:flatwhite-home-card`.

## Install

In Home Assistant's Marketplace (or HACS), add `cannuk/flatwhite-cabin` as a custom repository of type Dashboard, then download it.

## What's added

| Setting | Card |
|---|---|
| `tanks` | Level cards, one per tank: the panel is the tank. Amber when low, grey with the last good level when the sensor is silent. |
| `pump` | Running or not, the last run and its rate. On its room's page also the last 24 hours, the rules it waits for and an optional start / stop button that needs a second tap. |
| `water` | Pumped and used per day for two weeks. |
| `rain` | The next hour, shown only when rain is close. |
| `trend` | One or two temperatures over the last day. |
| `sun` | The next sunset or sunrise under the greeting. |

`placement` puts `tanks`, `pump`, `water` and `trend` on a room's page (`water` by default for the first three). A room can have its own `color`.

```yaml
type: custom:flatwhite-home-card
sun: sun.sun
rooms:
  - { id: water, name: Water, icon: mdi:water, color: "#0a84ff" }
tanks:
  - name: Main tank
    level: sensor.tank_percent          # percent full
    last_level: sensor.tank_last_good   # optional: shown greyed when level has no reading
    gallons: sensor.tank_gallons
    seen: sensor.tank_probe.last_seen   # an entity, or one of its attributes
    pump: switch.pump
    pump_effect: fills                  # or drains
    low: 20
pump:
  switch: switch.pump
  status: sensor.pump_status
  last_stop: input_datetime.pump_last_stop
  rate: sensor.pump_rate
  checks:
    - { entity: binary_sensor.tank_has_room, name: Tank has room }
  control: admin                        # true for everyone; leave out for no button
water:
  used: sensor.water_used_today         # daily meters with long-term statistics
  pumped: sensor.water_pumped_today
rain:
  entity: sensor.rain_next_hour         # attribute minutes: [[time in ms, amount per hour], ...]
  show: binary_sensor.rain_soon
trend:
  name: Temperature
  series:
    - { entity: sensor.pool_temperature, name: Pool }
    - { entity: sensor.outside_temperature, name: Outside }
```

`src/tank.ts`, `src/pump.ts`, `src/water.ts`, `src/rain.ts` and `src/trend.ts` list every option.

## License

MIT, as the original. See [LICENSE](LICENSE).
