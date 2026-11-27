export type MediaItem={event:string;kind:"IMAGE"|"VIDEO";load:()=>Promise<File>;index?:number;caption?:string};
type Batch={items:Map<string,MediaItem>;expected?:number;timer?:ReturnType<typeof setTimeout>};
export class MediaAlbumBuffer{
 private batches=new Map<string,Batch>();
 constructor(private emit:(items:MediaItem[])=>void,private idleMs=1800,private albumWaitMs=12000){}
 private get(key:string){let b=this.batches.get(key);if(!b){if(this.batches.size>=32)this.flush(this.batches.keys().next().value!);b={items:new Map()};this.batches.set(key,b)}return b}
 private arm(key:string,b:Batch){if(b.timer)clearTimeout(b.timer);if(b.expected&&b.items.size>=b.expected){this.flush(key);return}b.timer=setTimeout(()=>this.flush(key),key==="loose"?this.idleMs:this.albumWaitMs);b.timer.unref?.()}
 header(id:string,expected:number){if(!Number.isInteger(expected)||expected<1||expected>100)return;const key="album:"+id,b=this.get(key);b.expected=expected;this.arm(key,b)}
 add(item:MediaItem,albumId?:string){const key=albumId?"album:"+albumId:"loose",b=this.get(key);if(b.items.has(item.event))return;if(b.items.size>=100)return;b.items.set(item.event,item);this.arm(key,b)}
 flush(key:string){const b=this.batches.get(key);if(!b)return;this.batches.delete(key);if(b.timer)clearTimeout(b.timer);if(!b.items.size)return;const items=[...b.items.values()];if(items.every(x=>typeof x.index==="number"))items.sort((a,b)=>a.index!-b.index!);this.emit(items)}
 flushPending(){for(const key of [...this.batches.keys()])this.flush(key)}
 clear(){for(const b of this.batches.values())if(b.timer)clearTimeout(b.timer);this.batches.clear()}
}

