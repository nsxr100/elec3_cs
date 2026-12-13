# Structured listing addresses and confirmed locations

Listings now use searchable Province, City / municipality and Barangay choices, followed by a house/building/street/sitio/purok text field. No landmark is requested. Parent changes clear dependent choices and invalidate the previous property pin and distance.

## Landlord workflow

1. Enter the structured address and campus name/town.
2. Finish entering the address and leave the address fields. The completed address and campus are looked up automatically; this is not keystroke autocomplete. **Find address and campus again** remains available for an explicit retry. Existing confirmed or manually adjusted pins are preserved until their corresponding address/campus changes. Nominatim searches use cached, globally spaced requests. Unicode characters such as ñ and Ñ are sent intact.
3. Verify both markers. Choose Property (H) or Campus (C), then click the map or drag its marker to the correct building. If geocoding cannot match an address, manually place the missing marker. No city-center fallback is used.
4. Driving distance recalculates automatically when both pins are available or move; the calculation button also allows retrying. OSRM routes between the selected coordinates; these are driving estimates, not walking distances or a guarantee of exact travel distance.
5. Confirm both pins before saving. Changing an address, campus or pin clears the previous distance and confirmation. The backend recalculates distance before saving instead of trusting a posted distance.

Routes over 100 km are rejected under the existing listing limit. Routes snapped more than 500 metres away from a selected endpoint are rejected. Routing or tile outages require retrying; they do not create a fake distance.

## Missing house numbers and map recovery

Property lookup uses validated address codes and searches the original address first. Unmatched searches can retry City naming, Sto./Santo, Sta./Santa and ñ/n spelling variants, preserving house numbers and directional words. Searches are restricted to the Philippines; catalog label whitespace is removed. Successful searches are cached for 24 hours and missing results for five minutes. Requests remain serialized at least 1.1 seconds apart, with no retries/fallbacks after service errors. This follows the [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/): completed-field searches, not keystroke autocomplete, with caching and the application-wide request limit.

If the house number is unavailable but its street is found, the H? marker is explicitly approximate and must be moved to the actual building before routing or confirmation. If only the selected barangay/area is found, the map centers there without placing a property marker. The landlord can then click the actual building. An area center is never silently used as a house coordinate or saved distance. Campus lookup stays separate from property fallback. Saved, confirmed pins continue to bypass new geocoding for the same endpoints.

The listing stores the address codes, street and both confirmed coordinates in `location`. Public campus routing uses the saved property pin, plus the saved campus pin when the campus is unchanged. Selecting another campus triggers a new lookup. Changing that campus clears old route/map results.

## Database and deployment

Migration `012-structured-listing-location.sql` adds nullable `listings.location` JSONB. Existing listings remain readable; editing an old listing asks the landlord to select its structured address and verify pins. No existing address or historical distance is silently guessed or rewritten.

The migration was applied to the configured Supabase project during this update. For another database, run `node scripts/migrate-listing-location.js` with its DATABASE_URL and PGSSLROOTCERT. Then build and deploy the updated code normally. No new API keys are needed.

## Address catalog

The server bundles an address-catalog snapshot and exposes only the requested parent/child options through `/api/address-options`. Parent relationships are validated before saving. This keeps listing forms usable if the catalog provider is unavailable at runtime.

Source and retrieval date are stored in `server/address-catalog.json`. To refresh the snapshot, run `node scripts/refresh-address-catalog.js` and review the changes before deployment. The refresh script validates counts, unique barangay codes and city-parent mappings before replacing the file. It uses [PSGC Cloud API v2](https://psgc.cloud/api-docs/v2), a community service based on PSGC data; it is separate from the geocoding and road-routing providers. Regions without a province, such as NCR, have an explicitly labelled no-province choice.

## Verification

Backend tests cover address parent validation, coordinate persistence, server-computed distance, permission restrictions, coordinate-based routing/cache keys and excessive road snapping. Browser checks verified dependent dropdown resets, unmatched-address/manual-pin recovery, an actual OSRM response, confirmation gating and invalidation after editing the street. Browser testing used an isolated in-memory dataset, not a new public listing.
