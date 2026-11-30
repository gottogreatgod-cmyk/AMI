# AMI chart visibility, confluences and internal trace

## Governing rule

Presentation and analysis are separate. A hidden chart overlay or collapsed panel never disables the scanner, removes its evidence, or changes the lifecycle calculation. Display preferences live under UserWorkspaceSettings; the engine receives confluence modes separately.

## View profiles

- **Clean Hybrid** is the default: active plan levels, MSS/sweep/retest markers, radar, quant alignment and inter-market context remain available without filling the chart with every diagnostic.
- **SMC Focus** exposes structure, liquidity and zone diagnostics.
- **Quant Focus** prioritizes quant strategy alignment and market context.
- **Full Analysis** exposes every current visual layer.
- Any manual change switches to **Custom**.

## Confluence semantics

- **Required**: a missing or failed optional confluence rejects that SMC candidate.
- **Supporting**: AMI evaluates and records it, but it does not block a candidate. It is qualitative context, not a numeric probability or synthetic score.
- **Observe only**: AMI records it without using it for qualification.

The mandatory SMC core remains confirmed liquidity sweep → opposite structure break → displacement → valid FVG. The currently gateable optional SMC confluences are Order Block overlap, Premium/Discount and a UTC session window. Quant strategy votes, HTF state and NQ/VIX/GC remain contextual inputs, not hidden gates or a composite probability score.

## Trace persistence

SmcTraceLedger is user-, symbol- and timeframe-scoped. It stores unique engine events and setup evaluations, including rejected candidates, the evaluated candle OHLCV, ATR, confluence evidence, settings version, full workspace settings snapshot, effective SMC engine configuration and engine version. Re-evaluating the same deterministic candidate under a later settings version creates a distinct evaluation record; original evidence and its config snapshot are not rewritten. Lifecycle status may advance while the original evaluation snapshot remains intact.

## Pine and server boundary

AMI server and native chart remain authoritative for AMI settings and calculations. Pine cannot poll arbitrary local AMI HTTP endpoints or mutate saved script inputs. Pine alerts continue to send events outward to AMI. Matching Pine inputs remain manually configurable; the AMI server-side trace does not depend on Pine visibility settings.
