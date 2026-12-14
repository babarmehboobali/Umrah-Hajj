import {exportVerifiedFile,exportableFile} from '../src/features/nearby/attachmentExport';
const file={peer:'p',scope:'s',mine:false,id:'id',hash:'digest',size:3,name:'../test.jpg',created:1,complete:true};
function fixture(){
  const bytes=new Uint8Array([1,2,3]);
  const io={
    current:jest.fn(()=>true),
    rows:jest.fn(async()=>[file]),
    read:jest.fn(async():Promise<{data:Uint8Array;name:string}|null>=>({name:file.name,data:bytes})),
    create:jest.fn(async()=>'content://test'),
    write:jest.fn(async()=>{})
  };
  return {io,bytes};
}
it('writes the freshly verified file once using a safe leaf name',async()=>{
  const {io,bytes}=fixture();
  await exportVerifiedFile(file,io);
  expect(io.create).toHaveBeenCalledWith('_test.jpg',bytes);
  expect(io.write).toHaveBeenCalledWith('content://test',bytes);
  expect(io.write).toHaveBeenCalledTimes(1);
});
it('requires the exact completed, unremoved file and current peer scope',()=>{
  expect(exportableFile(file,[file])).toBe(true);
  for(const delta of [{scope:'changed'},{peer:'other'},{mine:true},{id:'other'},{hash:'different'},
    {complete:false},{removed:true as const},{media:{kind:'image' as const}},{created:2},{name:'other'},{size:2}]){
    expect(exportableFile(file,[{...file,...delta}])).toBe(false);
  }
});
it('refuses an unavailable attachment without creating a document',async()=>{
  const {io}=fixture();io.read.mockResolvedValue(null);
  await expect(exportVerifiedFile(file,io)).rejects.toThrow();
  expect(io.create).not.toHaveBeenCalled();
});
it('refuses a recall while opening the destination',async()=>{
  const {io}=fixture();
  io.create.mockImplementation(async()=>{io.rows.mockResolvedValue([]);return 'content://test';});
  await expect(exportVerifiedFile(file,io)).rejects.toThrow();
  expect(io.write).not.toHaveBeenCalled();
});
it('blocks a changed account, unmounted thread or lost access during re-read',async()=>{
  const {io}=fixture();
  io.read.mockImplementation(async()=>{io.current.mockReturnValue(false);return {name:file.name,data:new Uint8Array(3)};});
  await expect(exportVerifiedFile(file,io)).rejects.toThrow();
  expect(io.create).not.toHaveBeenCalled();expect(io.write).not.toHaveBeenCalled();
});
