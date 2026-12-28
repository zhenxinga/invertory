import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Toaster } from 'sonner';
export const axiosForBackend=axios.create();
export const logger=console;
const getLocalUser=async()=> (await axios.get('/api/local-auth/session')).data.user;
export const useCurrentUserProfile=()=>{const [user,setUser]=useState({});useEffect(()=>{let active=true;getLocalUser().then(value=>{if(active)setUser({userId:'local_admin',id:'local_admin',name:value.name,account:value.account})}).catch(()=>undefined);return()=>{active=false}},[]);return user};
export const ROLE_SUBJECT='role';
export const AbilityContext=React.createContext({can:(role)=>['role_admin','role_operator'].includes(role)});
export const CanRole=({roles,children})=>roles.some(role=>['role_admin','role_operator'].includes(role))?children:null;
export const AppContainer=({children})=><>{children}<Toaster richColors /></>;
export const ErrorRender=({error})=><pre>{String(error)}</pre>;
export const NotFoundRender=()=> <p>页面不存在</p>;
export const UniversalLink=({to,href,children,...props})=><a href={href||to} {...props}>{children}</a>;
async function uploadFile(file:File) {
  const form = new FormData();
  form.append('file', file);
  const {data} = await axios.post('/api/file/upload', form);
  if (!data.success) throw new Error(data.message);
  return {data:{bucket_id:'local',file_path:data.url,download_url:data.url,id:data.url}};
}
export const getDataloom=async()=>({service:{session:{signOut:async()=>{await axios.post('/api/local-auth/logout')},getUserInfo:async()=>{try{const user=await getLocalUser();return {data:{user_info:{user_id:1,email:user.account,name:[{language_code:2052,text:user.name}]}}}}catch(error){return {data:null,error}}},redirectToLogin:async({returnUrl}={})=>{const next=returnUrl?new URL(returnUrl,window.location.origin).pathname:'/';window.location.assign(`/login?next=${encodeURIComponent(next)}`);return {data:'success'}}}},storage:{from:()=>({uploadFile})}});
export const getEnv=()=>({});
export const getDefaultBucketId=()=>null;
export const getAssetsUrl=(url)=>url;
export class UserProfileService {async getUserProfile(id){return {id,name:id==='local_admin'?'演示管理员':id}}}
export class UserService {async searchUsers(){return {users:[useCurrentUserProfile()]}} async listUsersByIds(ids){return {users:ids.map(id=>({id,name:id}))}}}
export class DepartmentService {async searchDepartments(){return {departments:[]}}}
