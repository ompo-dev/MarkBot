import {cloudHandle} from "../../services/cloud-app";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const GET=(request:Request)=>cloudHandle(request);
