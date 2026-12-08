import express from 'express';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

export const photoPath = /^\/uploads\/listings\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
export function imageType(bytes) {
  if(!Buffer.isBuffer(bytes))return null;
  if(bytes.length>3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return {ext:'jpg',mime:'image/jpeg'};
  if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return {ext:'png',mime:'image/png'};
  if(bytes.length>12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')return {ext:'webp',mime:'image/webp'};
  return null;
}
export function registerListingPhotos(app,{mode,config,landlord,directory}) {
  app.post('/api/listing-photos',landlord,express.raw({type:['image/jpeg','image/png','image/webp'],limit:'4mb'}),async(req,res)=>{
    const type=imageType(req.body);
    if(!type||type.mime!==req.get('Content-Type')?.split(';')[0])return res.status(400).json({message:'Choose a JPEG, PNG or WebP photo, up to 4 MB.'});
    const key=`${req.user.id}/${randomUUID()}.${type.ext}`;
    if(mode==='supabase'){
      const {error}=await req.store.client.storage.from('listing-photos').upload(key,req.body,{contentType:type.mime,upsert:false});
      if(error)return res.status(503).json({message:'Photo upload failed. Check the connection and listing-photo storage setup.'});
    }else{
      await mkdir(path.join(directory,req.user.id),{recursive:true});
      await writeFile(path.join(directory,key),req.body,{flag:'wx'});
    }
    res.status(201).json({image:'/uploads/listings/'+key});
  });
  if(mode==='demo')app.use('/uploads/listings',express.static(directory,{dotfiles:'deny',immutable:true,maxAge:'1y'}));
  else app.get('/uploads/listings/:owner/:file',(req,res)=>{
    if(!photoPath.test(req.path))return res.sendStatus(404);
    res.redirect(302,`${new URL(config.url).origin}/storage/v1/object/public/listing-photos/${req.params.owner}/${req.params.file}`);
  });
}
