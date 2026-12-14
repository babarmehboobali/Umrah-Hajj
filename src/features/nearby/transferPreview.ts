import {base64ToBytes,bytesToBase64} from '@/engines/BeaconProtocol';
import {validFileJpeg,validThumb} from './directAttachmentMedia';

// A 12x12 opaque RGB565 centre crop. No EXIF, cache file, remote URL or partial JPEG decode.
// Load the optional renderer only when needed. A preview failure must never stop delivery.
const side=12;
export function tinyPhoto(data:Uint8Array):string|undefined {
  if(!validFileJpeg(data))return;
  try {
    const {Skia,ColorType,AlphaType}=require('@shopify/react-native-skia') as typeof import('@shopify/react-native-skia');
    const encoded=Skia.Data.fromBytes(data);
    try {
      const image=Skia.Image.MakeImageFromEncoded(encoded);
      if(!image)return;
      try {
        const surface=Skia.Surface.Make(side,side);
        if(!surface)return;
        try {
          const w=image.width(),h=image.height(),s=Math.min(w,h);
          const paint=Skia.Paint();
          try {
            surface.getCanvas().drawImageRect(image,Skia.XYWHRect((w-s)/2,(h-s)/2,s,s),Skia.XYWHRect(0,0,side,side),paint);
          }finally{paint.dispose();}
          const snap=surface.makeImageSnapshot();
          try {
            const rgba=snap.readPixels(0,0,{width:side,height:side,colorType:ColorType.RGBA_8888,alphaType:AlphaType.Opaque});
            if(!(rgba instanceof Uint8Array)||rgba.length!==side*side*4)return;
            const packed=new Uint8Array(side*side*2);
            for(let i=0,j=0;i<rgba.length;i+=4,j+=2){
              packed[j]=(rgba[i]!&248)|(rgba[i+1]!>>5);
              packed[j+1]=((rgba[i+1]!&28)<<3)|(rgba[i+2]!>>3);
            }
            return bytesToBase64(packed);
          }finally{snap.dispose();}
        }finally{surface.dispose();}
      }finally{image.dispose();}
    }finally{encoded.dispose();}
  }catch{return;}
}

export function previewUri(thumb:unknown):string|undefined {
  if(!validThumb(thumb))return;
  try {
    const {Skia,ImageFormat,ColorType,AlphaType}=require('@shopify/react-native-skia') as typeof import('@shopify/react-native-skia');
    const packed=base64ToBytes(thumb);
    const rgba=new Uint8Array(side*side*4);
    for(let i=0,j=0;i<packed.length;i+=2,j+=4){
      const n=(packed[i]!<<8)|packed[i+1]!;
      rgba[j]=Math.round((n>>11)*255/31);
      rgba[j+1]=Math.round(((n>>5)&63)*255/63);
      rgba[j+2]=Math.round((n&31)*255/31);
      rgba[j+3]=255;
    }
    const pixels=Skia.Data.fromBytes(rgba);
    try {
      const bitmap=Skia.Image.MakeImage({width:side,height:side,colorType:ColorType.RGBA_8888,alphaType:AlphaType.Opaque},pixels,side*4);
      if(!bitmap)return;
      try{return 'data:image/png;base64,'+bitmap.encodeToBase64(ImageFormat.PNG);}
      finally{bitmap.dispose();}
    }finally{pixels.dispose();}
  }catch{return;}
}
