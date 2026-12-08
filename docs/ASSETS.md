# Assets

Illustrative room photographs are stored locally in `public/images`, downloaded from
Unsplash's image CDN. They are not photographs of verified Pangasinan boarding houses.
Replace them with your own authorized property photographs before using real listings.

Source image IDs (https://images.unsplash.com/<ID>):

- room-1.jpg: photo-1616486338812-3dadae4b4ace
- room-2.jpg: photo-1615874959474-d609969a20ed
- room-3.jpg: photo-1522708323590-d24dbb6b0267
- room-4.jpg: photo-1616594039964-ae9021a400a0
- room-5.jpg: photo-1505693416388-ac5ce068fe85
- room-6.jpg: photo-1560448204-e02f11c3d0e2

[Unsplash license](https://unsplash.com/license).
Icons: Lucide (ISC). Fonts: DM Sans and Manrope (SIL Open Font License),
bundled through the Fontsource variable-font npm packages.

## Distinct sample listing photos
26 separate Unsplash source photos are stored in public/images/listings. sources.json records their URLs and checksums. Each is illustrative and does not verify a listing or its amenities. Sample features, rules and descriptions are separate catalog data in server/listing-catalog.json. The local catalog upgrade runs once without changing accounts, leases, charges, payments, owner IDs or availability. Later landlord edits are preserved.
