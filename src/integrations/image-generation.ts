import { z } from "zod";
import { env } from "../config/env.js";
const predictionSchema=z.object({id:z.string().optional(),status:z.enum(["starting","processing","succeeded","failed","canceled"]),output:z.union([z.string(),z.array(z.string())]).nullable().optional(),error:z.string().nullable().optional(),urls:z.object({get:z.string().url().optional()}).optional()});
export function getImageGenerationStatus(){return {provider:"replicate",configured:Boolean(env.REPLICATE_API_TOKEN),keyPresent:Boolean(env.REPLICATE_API_TOKEN),model:env.REPLICATE_IMAGE_MODEL,maxPromptLength:1500,timeoutMs:90000};}
function safeUrl(value:string){const u=new URL(value);if(u.protocol!=="https:"||!(u.hostname==="replicate.delivery"||u.hostname.endsWith(".replicate.delivery")))throw new Error("Unsupported image output URL.");return u.toString();}
export async function generateImage(prompt:string):Promise<{images:{url:string;provider:"replicate";model:string}[];latencyMs:number}>{
 if(!env.REPLICATE_API_TOKEN)throw new Error("Image provider is not configured.");
 const started=Date.now(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),90000);
 try{
  let response=await fetch("https://api.replicate.com/v1/models/"+env.REPLICATE_IMAGE_MODEL+"/predictions",{method:"POST",headers:{Authorization:"Bearer "+env.REPLICATE_API_TOKEN,"Content-Type":"application/json",Prefer:"wait=30"},body:JSON.stringify({input:{prompt,aspect_ratio:"1:1",output_format:"webp"}}),signal:controller.signal});
  if(!response.ok)throw new Error("Image provider request failed.");
  let parsed=predictionSchema.safeParse(await response.json());if(!parsed.success)throw new Error("Unexpected image provider response.");let prediction=parsed.data;
  while(prediction.status==="starting"||prediction.status==="processing"){
   if(!prediction.urls?.get)throw new Error("Missing prediction polling URL.");
   await new Promise(r=>setTimeout(r,1200));response=await fetch(prediction.urls.get,{headers:{Authorization:"Bearer "+env.REPLICATE_API_TOKEN},signal:controller.signal});
   if(!response.ok)throw new Error("Image polling failed.");parsed=predictionSchema.safeParse(await response.json());if(!parsed.success)throw new Error("Unexpected polling response.");prediction=parsed.data;
  }
  if(prediction.status!=="succeeded")throw new Error("Image generation did not succeed.");
  const output=prediction.output?(Array.isArray(prediction.output)?prediction.output:[prediction.output]):[];
  const images=output.slice(0,4).map(url=>({url:safeUrl(url),provider:"replicate" as const,model:env.REPLICATE_IMAGE_MODEL}));
  if(!images.length)throw new Error("No image output returned.");return {images,latencyMs:Date.now()-started};
 }finally{clearTimeout(timer);}
}