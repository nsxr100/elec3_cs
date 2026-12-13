import React,{useEffect,useId,useRef,useState} from 'react';
import 'leaflet/dist/leaflet.css';
import {api} from './api';

function AddressSelect({label,items,value,onChange,disabled}) {
  const [query,setQuery]=useState(''),[open,setOpen]=useState(false),[active,setActive]=useState(0);
  const id=useId(),chosen=items.find(item=>item.code===value);
  const visible=items.filter(item=>item.name.toLowerCase().includes(query.trim().toLowerCase()));
  const activeIndex=Math.min(active,Math.max(0,visible.length-1));
  useEffect(()=>{if(disabled){setOpen(false);setQuery('');}},[disabled]);
  function select(item){if(!item)return;onChange(item.code);setQuery('');setOpen(false);}
  return <div className="field address-combobox"><label htmlFor={id}>{label}</label><div className="address-combobox-control"><input id={id} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={id+'-options'} aria-activedescendant={open&&visible.length?id+'-option-'+activeIndex:undefined} autoComplete="off" required disabled={disabled} placeholder={'Type or choose '+label.toLowerCase()} value={open?query:chosen?.name||''} onFocus={()=>{setQuery('');setActive(0);setOpen(true);}} onBlur={()=>setOpen(false)} onChange={e=>{setQuery(e.target.value);setActive(0);setOpen(true);if(value)onChange('');}} onKeyDown={e=>{
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(!open){setQuery('');setOpen(true);setActive(0);}else setActive(index=>Math.max(0,Math.min(visible.length-1,index+(e.key==='ArrowDown'?1:-1))));}
    if(e.key==='Enter'&&open){e.preventDefault();select(visible[activeIndex]);}
    if(e.key==='Escape'){e.preventDefault();setOpen(false);}
  }}/><span className="address-combobox-chevron" aria-hidden="true">⌄</span></div>{open&&<ul id={id+'-options'} className="address-options" role="listbox" aria-label={label+' choices'}>{visible.map((item,index)=><li key={item.code} id={id+'-option-'+index} role="option" aria-selected={item.code===value} className={index===activeIndex?'highlighted':''} onMouseDown={e=>e.preventDefault()} onClick={()=>select(item)}>{item.name}</li>)}{!visible.length&&<li className="address-no-results" role="presentation">No matching options</li>}</ul>}</div>;
}

function PinMap({origin,destination,focus,active,onPin}) {
  const container=useRef(),map=useRef(),markers=useRef([]),handler=useRef();
  const [error,setError]=useState('');
  handler.current=latlng=>onPin(active,{lat:latlng.lat,lon:latlng.lng});
  useEffect(()=>{
    let gone=false;
    import('leaflet').then(({default:L})=>{
      if(gone)return;
      const m=map.current=L.map(container.current,{scrollWheelZoom:false}).setView([16,121],6);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors',referrerPolicy:'strict-origin-when-cross-origin'}).on('tileerror',()=>setError('Map tiles could not load. Retry when the map service is available; do not confirm pins you cannot verify.')).addTo(m);
      m.on('click',e=>handler.current(e.latlng));
      // Render saved or geocoded points after the asynchronous map initialization.
      m.fire('haya-ready');
      setReady(true);
    }).catch(()=>setError('Map unavailable. Please retry before confirming this location.'));
    return()=>{gone=true;map.current?.remove();map.current=null;};
  },[]);
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    if(!ready||!map.current)return;
    let gone=false;
    import('leaflet').then(({default:L})=>{
      if(gone||!map.current)return;
      markers.current.forEach(m=>m.remove());markers.current=[];
      for(const [kind,point] of [['origin',origin],['destination',destination]])if(point){
        const marker=L.marker([point.lat,point.lon],{draggable:true,icon:L.divIcon({className:'haya-map-pin',html:kind==='origin'?(point.approximation?'H?':'H'):'C',iconSize:[30,30],iconAnchor:[15,15]})}).addTo(map.current).bindPopup(kind==='origin'?(point.approximation?'Approximate street pin — move to the actual building':'Property (H)'):'Campus (C)');
        marker.on('dragend',()=>{const p=marker.getLatLng();onPin(kind,{lat:p.lat,lon:p.lng});});markers.current.push(marker);
      }
      const points=[origin,destination].filter(Boolean).map(p=>[p.lat,p.lon]);
      if(focus&&!origin)map.current.setView([focus.lat,focus.lon],16);
      else if(points.length)map.current.fitBounds(points,{padding:[35,35],maxZoom:16});
    });
    return()=>{gone=true;};
  },[ready,origin,destination,focus]);
  return <><div className="listing-pin-map" ref={container} aria-label="Property and campus location map"/>{error&&<p role="alert">{error}</p>}</>;
}

export function ListingLocation({value,onChange,busy}) {
  const saved=value.location;
  const [province,setProvince]=useState(saved?.province_code||''),[city,setCity]=useState(saved?.city_code||''),[barangay,setBarangay]=useState(saved?.barangay_code||'');
  const [street,setStreet]=useState(saved?.street||''),[campus,setCampus]=useState(value.campus||'Pangasinan State University, Lingayen');
  const [provinces,setProvinces]=useState([]),[cities,setCities]=useState([]),[barangays,setBarangays]=useState([]),[optionsError,setOptionsError]=useState(''),[retry,setRetry]=useState(0);
  const [origin,setOrigin]=useState(saved?.origin||null),[destination,setDestination]=useState(saved?.destination||null),[active,setActive]=useState('origin');
  const [distance,setDistance]=useState(''),[confirmed,setConfirmed]=useState(false),[pending,setPending]=useState(false),[note,setNote]=useState('');
  const revision=useRef(0),lastLookup=useRef('');
  const [editing,setEditing]=useState(false),[mapFocus,setMapFocus]=useState(null);
  useEffect(()=>()=>{revision.current++;},[]);
  useEffect(()=>{let valid=true;setOptionsError('');api('/address-options').then(rows=>{if(valid)setProvinces(rows);}).catch(e=>{if(valid)setOptionsError(e.message);});return()=>{valid=false;};},[retry]);
  useEffect(()=>{let valid=true;setCities([]);if(province)api('/address-options?province='+province).then(rows=>{if(valid)setCities(rows);}).catch(e=>{if(valid)setOptionsError(e.message);});return()=>{valid=false;};},[province,retry]);
  useEffect(()=>{let valid=true;setBarangays([]);if(city)api('/address-options?city='+city).then(rows=>{if(valid)setBarangays(rows);}).catch(e=>{if(valid)setOptionsError(e.message);});return()=>{valid=false;};},[city,retry]);
  const town=cities.find(x=>x.code===city)?.name||'',region=provinces.find(x=>x.code===province)?.name||'',village=barangays.find(x=>x.code===barangay)?.name||'';
  const address=[street.trim(),village,town,region.replace(' (no province)',''),'Philippines'].filter(Boolean).join(', ');
  const propertyComplete=!!(province&&town&&village&&street.trim());
  const complete=propertyComplete&&campus.trim().length>=5;
  function invalidate(){revision.current++;setDistance('');setConfirmed(false);setPending(false);setNote('Location changed. Verify both pins and recalculate the route.');}
  function changeAddress(job){job();lastLookup.current='';invalidate();setOrigin(null);setMapFocus(null);}
  function pin(kind,point){invalidate();lastLookup.current='';if(kind==='origin')setMapFocus(null);(kind==='origin'?setOrigin:setDestination)(point);}
  useEffect(()=>{onChange(complete&&confirmed&&!origin?.approximation&&distance!==''?{address,city:town,campus,distance:Number(distance),location:{province_code:province,city_code:city,barangay_code:barangay,street:street.trim(),origin,destination}}:null);},[complete,confirmed,distance,address,town,campus,province,city,barangay,street,origin,destination,onChange]);
  async function locate(force=false){
    if(!propertyComplete)return;
    const findOrigin=force||!origin,findCampus=campus.trim().length>=5&&(force||!destination);
    if(!findOrigin&&!findCampus)return;
    lastLookup.current=address+'|'+campus.trim();
    const ticket=++revision.current;setPending(true);setConfirmed(false);setDistance('');setNote('Looking up the completed address. Check the resulting map pins.');
    const results=await Promise.allSettled([
      findOrigin?api('/listing-location',{method:'POST',body:{query:address,property:{province_code:province,city_code:city,barangay_code:barangay,street:street.trim()}}}):Promise.resolve(origin),
      findCampus?api('/listing-location',{method:'POST',body:{query:campus.trim()}}):Promise.resolve(destination)
    ]);
    if(ticket!==revision.current)return;
    const found=results[0].status==='fulfilled'?results[0].value:null;
    setMapFocus(found?.focusOnly?found:null);setOrigin(found?.focusOnly?null:found);setDestination(results[1].status==='fulfilled'?results[1].value:null);
    setNote(found?.approximation?found.approximation:results.some(r=>r.status==='rejected')?'An exact address match was unavailable. Check the matched pins, or place the missing pin manually. No city-center distance has been substituted.':'Locations found automatically. Verify the pins are at the correct buildings; you can drag them to adjust.');setPending(false);
  }
  useEffect(()=>{
    // A completed-field lookup, never autocomplete or a request on each keystroke.
    if(editing||busy||!propertyComplete||(origin&&destination))return;
    const key=address+'|'+campus.trim();
    if(lastLookup.current===key)return;
    const timer=setTimeout(()=>locate(),250);
    return()=>clearTimeout(timer);
  },[editing,busy,propertyComplete,address,campus,origin,destination]);
  async function calculate(){
    if(!origin||!destination||origin.approximation)return;
    const ticket=++revision.current;setPending(true);setDistance('');setConfirmed(false);setNote('Calculating a driving route between these pins…');
    try{const route=await api('/listing-distance',{method:'POST',body:{address,city:town,campus,origin,destination}});if(ticket!==revision.current)return;if(route.kilometers>100)throw Error('The campus is more than 100 km away. Check both pins.');setDistance(route.kilometers);setNote(`${route.kilometers} km · about ${route.minutes} minutes driving. Approximate road distance; confirm these are the correct endpoints.`);}
    catch(e){if(ticket===revision.current)setNote(e.message);}
    finally{if(ticket===revision.current)setPending(false);}
  }
  useEffect(()=>{
    if(!complete||!origin||!destination||origin.approximation)return;
    const timer=setTimeout(calculate,450);
    return()=>clearTimeout(timer);
  },[complete,origin,destination,address,campus]);
  return <section className="listing-address-section">
    <h3>Property address</h3>{!saved&&value.address&&<p className="form-hint">Previous address: {value.address}. Choose its address details and verify the map pins before saving.</p>}
    {optionsError&&<p role="alert">Address options unavailable: {optionsError} <button type="button" onClick={()=>setRetry(x=>x+1)}>Retry address options</button></p>}
    <div className="form-grid" onFocusCapture={()=>setEditing(true)} onInputCapture={()=>setEditing(true)} onBlurCapture={()=>setEditing(false)}><AddressSelect label="Province" items={provinces} value={province} disabled={busy} onChange={code=>changeAddress(()=>{setProvince(code);setCity('');setBarangay('');})}/><AddressSelect label="City / municipality" items={cities} value={city} disabled={!province||busy} onChange={code=>changeAddress(()=>{setCity(code);setBarangay('');})}/><AddressSelect label="Barangay" items={barangays} value={barangay} disabled={!city||busy} onChange={code=>changeAddress(()=>setBarangay(code))}/><label className="field"><span>House / building no., street, sitio or purok</span><input value={street} required maxLength={120} onChange={e=>changeAddress(()=>setStreet(e.target.value))}/></label><label className="field"><span>Campus name and town</span><input value={campus} required maxLength={200} onChange={e=>{setCampus(e.target.value);lastLookup.current='';invalidate();setDestination(null);}}/></label><label className="field"><span>Approximate driving distance to campus (km)</span><input value={distance} readOnly placeholder="Confirm pins and calculate" aria-label="Calculated driving distance"/></label></div>
    <p className="form-hint">{propertyComplete?address:'Choose the province, city/municipality and barangay, then enter the street or purok.'}</p>
    <button type="button" className="btn secondary" onClick={()=>locate(true)} disabled={!propertyComplete||pending||busy}>Find address and campus again</button>
    <div className="button-group" role="group" aria-label="Choose map pin to place"><button type="button" className="btn secondary" aria-pressed={active==='origin'} onClick={()=>setActive('origin')}>Property pin (H)</button><button type="button" className="btn secondary" aria-pressed={active==='destination'} onClick={()=>setActive('destination')}>Campus pin (C)</button></div>
    <p className="form-hint">After completing the address, leave the field to place the pins automatically. Check the building location before confirming. Click the map to place the selected pin, or drag a pin to the correct building. H = property; C = campus. Pins are public on your listing.</p>
    <PinMap origin={origin} destination={destination} focus={mapFocus} active={active} onPin={pin}/>{(origin?.approximation||mapFocus)&&<p role="status" className="form-hint">{origin?.approximation||mapFocus?.approximation}</p>}
    <button type="button" className="btn secondary" onClick={calculate} disabled={!complete||!origin||!destination||!!origin.approximation||pending||busy}>{pending?'Checking location…':'Calculate driving distance'}</button>
    <p role="status" className="form-hint">{note}</p>
    <label className="checkbox"><input type="checkbox" checked={confirmed} disabled={distance===''||pending} onChange={e=>setConfirmed(e.target.checked)}/>I checked that the property and campus pins are at the correct locations.</label>
  </section>;
}
