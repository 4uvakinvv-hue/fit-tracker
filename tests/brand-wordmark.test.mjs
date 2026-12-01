import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('the existing seasonal gym wordmark is the single source for in-app branding',()=>{
 const app=read('src/App.jsx'),gym=read('src/GymTraining.jsx'),brand=read('src/BrandWordmark.jsx'),css=read('src/gym-screen.css');
 assert.match(brand,/<i aria-hidden="true"\/>FORMA/);
 assert.match(app,/return <BrandWordmark className=\{compact/);
 assert.match(gym,/<BrandWordmark\/>/);
 assert.match(app,/<BrandWordmark as="h2" className="about-wordmark"/);
 assert.match(app,/<BrandWordmark as="span" className="why-kicker"/);
 assert.match(css,/skewX\(-25deg\)/);
 assert.match(css,/var\(--season-primary,#65caff\)/);
 assert.match(css,/font-style:italic/);
});
test('RuStore artwork stays on splash and as system icon, not the inner wordmark',()=>{
 const app=read('src/App.jsx'),brand=read('src/BrandWordmark.jsx');
 assert.match(app,/splash-current-brand"><img src=\{.*icons\/forma-192\.png/);
 assert.doesNotMatch(brand,/forma-192\.png|<img/);
 assert.match(read('public/manifest.webmanifest'),/forma-512\.png/);
});
