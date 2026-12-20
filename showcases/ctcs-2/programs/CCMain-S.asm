##CCMAIN SERVER
:reset
clr
:main_loop
slp 5
mov out1 1[virtual-signal=signal-grey] ;start of loop signal
mov out1 0
:send_dict
xmov out green
clr out
hlt
