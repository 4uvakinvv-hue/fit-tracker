import {useEffect,useRef,useState} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {normalizeWaypoints,routeKm,routeGpx,formatNumber} from './desktop-data.js';
export default function DesktopRoute({points,title,onChange,readOnly=false}){
 const host=useRef(null),mapRef=useRef(null),layer=useRef(null),latest=useRef(points),changeRef=useRef(onChange),locked=useRef(readOnly);
 latest.current=points;changeRef.current=onChange;locked.current=readOnly;
 const [lat,setLat]=useState(''),[lon,setLon]=useState(''),[error,setError]=useState(false);
 useEffect(()=>{const initial=normalizeWaypoints(latest.current),map=L.map(host.current).setView(initial.length?[initial[0][1],initial[0][0]]:[51,20],initial.length?12:4);mapRef.current=map;
 L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).on('tileerror',()=>setError(true)).on('tileload',()=>setError(false)).addTo(map);
 layer.current=L.layerGroup().addTo(map);if(initial.length>1)map.fitBounds(initial.map(([x,y])=>[y,x]),{padding:[25,25],maxZoom:15});
 map.on('click',e=>{if(!locked.current)changeRef.current([...normalizeWaypoints(latest.current),[e.latlng.lng,e.latlng.lat]].slice(0,5000));});
 const ro=typeof ResizeObserver==='undefined'?null:new ResizeObserver(()=>map.invalidateSize());ro?.observe(host.current);return()=>{ro?.disconnect();map.remove();mapRef.current=null;layer.current=null;};},[]);
 useEffect(()=>{if(!layer.current)return;layer.current.clearLayers();const rows=normalizeWaypoints(points);if(rows.length>1)L.polyline(rows.map(([x,y])=>[y,x]),{color:'#51c8f4',weight:4}).addTo(layer.current);rows.forEach(([x,y],i)=>L.circleMarker([y,x],{radius:6,color:'#e6f8ff',weight:2,fillColor:'#1474a5',fillOpacity:1}).bindTooltip(String(i+1)).addTo(layer.current));},[points]);
 function add(){const p=[Number(lon),Number(lat)];if(!lat.trim()||!lon.trim()||!normalizeWaypoints([p]).length)return;onChange([...points,p].slice(0,5000));mapRef.current?.setView([p[1],p[0]],12);setLat('');setLon('');}
 function download(){const url=URL.createObjectURL(new Blob([routeGpx(title,points)],{type:'application/gpx+xml'}));const a=document.createElement('a');a.href=url;a.download='forma-route.gpx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 return <section><h3>Маршрут</h3><div ref={host} className="fd-map" aria-label="Карта маршрута"/>{error&&<p className="fd-muted">Карта недоступна, можно ввести координаты.</p>}<p className="fd-muted">{points.length} точек · {formatNumber(routeKm(points))} км по прямым между точками, не расчёт дорог.</p>{!readOnly&&<><p>Кликни по карте, чтобы поставить точки.</p><div className="fd-row"><input aria-label="Широта" placeholder="Широта" type="number" step="any" value={lat} onChange={e=>setLat(e.target.value)}/><input aria-label="Долгота" placeholder="Долгота" type="number" step="any" value={lon} onChange={e=>setLon(e.target.value)}/><button type="button" className="fd-secondary" onClick={add}>Точка</button></div><button type="button" className="fd-secondary" disabled={!points.length} onClick={()=>onChange(points.slice(0,-1))}>Убрать последнюю</button></>}<button type="button" className="fd-secondary" disabled={points.length<2} onClick={download}>Скачать GPX</button></section>;
}
