import catalog from './listing-catalog.json' with {type:'json'};
export function decorateSampleListing(listing){return {...listing,...catalog[listing.id]};}
export function upgradeLocalCatalog(store){
  return store.transaction(data=>{
    if(data.listingCatalogVersion===2)return;
    data.listings=data.listings.map(decorateSampleListing);
    data.listingCatalogVersion=2;
  });
}

export const listingImages=[...new Set(Object.values(catalog).map(item=>item.image))];
