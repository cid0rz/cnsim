local s,m
for _,f in pairs(game.surfaces) do
  for _,e in pairs(f.find_entities_filtered{name="decider-combinator"}) do
    if e.combinator_description:find("^OFFER BOARD") then s,m=f,e.position end
  end
end
if not m then game.print("CNSim capture: no rail dispatcher 2.0 demo found") return end
local function p(x,y) return {m.x+x-92,m.y+y-82.5} end
local A,W=s.find_entity("train-stop",p(103,3)),s.find_entity("train-stop",p(69,197))
if not (A and W) then game.print("CNSim capture: the stops of provider A and requester W are missing") return end
local function put(x,y,name,count)
  local e=s.find_entity("steel-chest",p(x,y))
  if e then
    local i=e.get_inventory(defines.inventory.chest)
    i.clear()
    if count>0 then i.insert{name=name,count=count} end
  end
end
for k,c in ipairs({{"iron-gear-wheel",60},{"steel-plate",30},{"copper-plate",50},{"iron-plate",60}}) do
  for w=0,3 do
    put(71.5+7*w,-57.5+14*k,c[1],c[2])
    put(79.5+7*w,187.5+14*k,c[1],0)
  end
end
for k=0,2 do put(-43.5+14*k,86.5,"nuclear-fuel",5) end
for _,t in ipairs(game.train_manager.get_trains{surface=s}) do
  if t.group=="CNSim dispatcher 2" then t.manual_mode=false end
end
helpers.remove_path("cnsim-dispatcher2")
local function shot(name,x,y,w,h,zoom)
  game.take_screenshot{surface=s,position=p(x,y),resolution={w,h},zoom=zoom,path="cnsim-dispatcher2/"..name..".jpg",quality=90,show_entity_info=true,show_gui=false,daytime=0,anti_alias=true}
end
local still={[1]={"depots",-36,99,1792,1216,1},[15]={"dispatcher",77,86.5,1792,1184,1},[120]={"overview",60.5,100,2096,2496,0.25}}
local start=game.tick
local at_a,at_w,after,frames,done_a,done_w=0,0,0,0,false,false
game.tick_paused=false
script.on_nth_tick(10,function()
  local n=(game.tick-start)/10
  if n<1 then return end
  n=math.floor(n)
  local a=still[n]
  if a then shot(a[1],a[2],a[3],a[4],a[5],a[6]) end
  if n<=750 and n%6==0 then shot(string.format("delivery-%04d",n/6-1),60.5,100,1048,1248,0.125) end
  if not done_a then
    if A.get_stopped_train() then at_a=at_a+1 elseif at_a>0 then after=after+1 end
    if at_a==20 then shot("provider",87,-2,1600,640,1.25) end
    if at_a>0 then shot(string.format("visit-%04d",frames),87,-2,1200,480,0.9375) frames=frames+1 end
    if after>=8 or frames>=150 then done_a=true game.print("CNSim capture: provider A is done") end
  end
  if not done_w and W.get_stopped_train() then
    at_w=at_w+1
    if at_w==15 then shot("requester",85,202,1600,640,1.25) done_w=true game.print("CNSim capture: requester W is done") end
  end
  if n%60==0 then game.print("CNSim capture: running, "..math.floor(n/6).." seconds") end
  if (n>=750 and done_a and done_w) or n>=1800 then
    script.on_nth_tick(10,nil)
    local missed=(done_a and done_w) and "" or " (no train came to A or W: run it again)"
    game.print("CNSim capture: finished, the pictures are in script-output/cnsim-dispatcher2"..missed)
  end
end)
game.print("CNSim capture: running for two to five minutes, leave the game unpaused")
