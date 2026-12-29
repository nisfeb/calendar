::  Unit tests for /lib/calendar: what the occurrence cache is current
::  for, and the walks that build it staying bounded.
::
/+  *test, cal=calendar, rr=rrule, once=rules-once, krr=rules-rrule, tarball
|%
++  kind-for
  |=  r=rail:tarball
  ^-  (unit kind:rules:cal)
  ?:  =(%once name.r)  `once
  ?:  =(%rrule name.r)  `krr
  ~
++  at  ~2026.11.2..10.00.00
++  timed-once
  ^-  event:cal
  [%timed [[/lib/rules %once] ~ at] ~ [%dur ~h1] [~ ~] ~]
::
++  test-cache-ver-follows-zone
  =/  c  fresh-calendar:cal
  ;:  weld
    (expect !>(!=((cache-ver:cal c) (cache-ver:cal c(zone `'Europe/Berlin')))))
    (expect !>(!=((cache-ver:cal c) (cache-ver:cal c(horizon ~d1)))))
    (expect-eq !>((cache-ver:cal c)) !>((cache-ver:cal c(title 'renamed'))))
  ==
::
++  test-inflate-date-years
  =/  o  (inflate-date:cal ~ %bday 3 1 ~2029.6.1)
  ::  1970 through 2029, one a year: a day's span puts both its edges in
  (expect-eq !>((mul 2 60)) !>((lent (tap:on-order:cal o))))
::
++  test-inflate-date-cap
  ::  a thru a million years out walks no more than max-live years
  =/  o  (inflate-date:cal ~ %bday 3 1 (year [[& 1.000.000] 1 1 [0 0 0 ~]]))
  =/  last  (ram:on-order:cal o)
  ?>  ?=(^ last)
  ;:  weld
    (expect-eq !>((mul 2 +(max-live:cal))) !>((lent (tap:on-order:cal o))))
    (expect-eq !>((add 1.970 max-live:cal)) !>(y:(yore key.u.last)))
  ==
::
++  test-lift
  ::  a current noun comes back as it is; a phase 1 one becomes %default
  =/  c  fresh-calendar:cal
  =/  old=calendar-1:cal  ['Old' ~ ~d30 (malt ~[[%one timed-once]])]
  =/  l=calendar:cal  (lift:cal old)
  =/  d=(unit cal:cal)  (~(get by cals.l) %default)
  ;:  weld
    (expect-eq !>(c) !>((lift:cal c)))
    (expect-eq !>('Old') !>(title.l))
    (expect-eq !>(1) !>(?~(d 0 ~(wyt by entries.u.d))))
  ==
::
++  test-inflate-once
  =/  res  (inflate:cal (malt ~[[%one timed-once]]) kind-for (add at ~d30) ~)
  =/  keys=(list @da)  (turn (tap:on-order:cal order.res) head)
  ;:  weld
    ::  a once event is one span: its start and its end
    (expect-eq !>(~[at (add at ~h1)]) !>(keys))
    (expect-eq !>(~) !>(stops.res))
  ==
::
++  test-window
  =/  res  (inflate:cal (malt ~[[%one timed-once]]) kind-for (add at ~d30) ~)
  ;:  weld
    (expect-eq !>(1) !>(~(wyt in (window:cal order.res (sub at ~h1) (add at ~m1)))))
    ::  a span ending exactly at from is over
    (expect-eq !>(0) !>(~(wyt in (window:cal order.res (add at ~h1) (add at ~h2)))))
    (expect-eq !>(0) !>(~(wyt in (window:cal order.res (add at ~d1) (add at ~d2)))))
  ==
::
++  daily
  |=  dom=(unit @ud)
  ^-  event:cal
  :*  %timed  [[/lib/rules %rrule] (malt ~[['rrule' s+'FREQ=DAILY']]) at]
      ~  [%dur ~h1]  [dom ~]  ~
  ==
++  starts
  |=  [e=event:cal thru=@da]
  ^-  (list @da)
  %+  murn  (tap:on-order:cal order:(inflate:cal (malt ~[[%e e]]) kind-for thru ~))
  |=  [k=@da rs=(set ref:cal)]
  ?.((lien ~(tap in rs) |=(r=ref:cal =(k l.span.r))) ~ `k)
::
++  test-walk-bound-and-thru
  ;:  weld
    ::  a COUNT bound of 3 is three occurrences, not four
    (expect-eq !>(~[at (add at ~d1) (add at ~d2)]) !>((starts (daily `3) (add at ~d30))))
    ::  an occurrence exactly at thru is in; the next is not
    (expect-eq !>(~[at (add at ~d1) (add at ~d2)]) !>((starts (daily ~) (add at ~d2))))
  ==
::
++  test-ensure-default
  ::  fresh-calendar starts with %default; ensure-default fills missing
  ::  %default (and bunted title/horizon) without disturbing existing ones
  =/  fresh  fresh-calendar:cal
  =/  empty=calendar:cal  [%2 'Mine' `'Europe/Berlin' ~d90 ~]
  =/  work=cal:cal  [['Work' '#336699' %local ~] ~ ~ 5]
  =/  no-def=calendar:cal  [%2 'Mine' ~ ~d90 (~(put by *(map @ta cal:cal)) %work work)]
  =/  custom=cal:cal  [['Personal' '#ff0000' %local ~] ~ ~ 7]
  =/  kept=calendar:cal  [%2 'Mine' ~ ~d90 (~(put by *(map @ta cal:cal)) %default custom)]
  =/  from-empty  (ensure-default:cal empty)
  =/  from-no-def  (ensure-default:cal no-def)
  =/  j=json  (calendar-json:cal *calendar:cal)
  ?>  ?=([%o *] j)
  =/  jcals=json  (~(got by p.j) 'calendars')
  ?>  ?=([%a *] jcals)
  ;:  weld
    ::  fresh-calendar already has %default
    (expect !>((~(has by cals.fresh) %default)))
    (expect-eq !>(fresh) !>((ensure-default:cal fresh)))
    ::  bunted *calendar becomes fresh-calendar via ensure-default and lift
    (expect-eq !>(fresh) !>((ensure-default:cal *calendar:cal)))
    (expect-eq !>(fresh) !>((lift:cal *calendar:cal)))
    ::  empty cals keeps title/zone/horizon and adds %default
    (expect-eq !>('Mine') !>(title.from-empty))
    (expect-eq !>(`'Europe/Berlin') !>(zone.from-empty))
    (expect-eq !>(~d90) !>(horizon.from-empty))
    (expect-eq !>(`fresh-cal:cal) !>((~(get by cals.from-empty) %default)))
    ::  missing %default preserves other calendars
    (expect-eq !>(`work) !>((~(get by cals.from-no-def) %work)))
    (expect-eq !>(`fresh-cal:cal) !>((~(get by cals.from-no-def) %default)))
    ::  existing %default is never overwritten
    (expect-eq !>(kept) !>((ensure-default:cal kept)))
    ::  calendar-json on a bunted store still exposes default
    (expect-eq !>(1) !>((lent p.jcals)))
  ==
::
++  test-window-edges
  =/  zero=event:cal  [%timed [[/lib/rules %once] ~ at] ~ [%dur ~s0] [~ ~] ~]
  =/  z  (inflate:cal (malt ~[[%z zero]]) kind-for (add at ~d1) ~)
  =/  one  (inflate:cal (malt ~[[%one timed-once]]) kind-for (add at ~d30) ~)
  ;:  weld
    ::  windows are [from to): a span starting at to is not in
    (expect-eq !>(0) !>(~(wyt in (window:cal order.one (sub at ~h2) at))))
    ::  a zero-length span at from is
    (expect-eq !>(1) !>(~(wyt in (window:cal order.z at (add at ~h1)))))
  ==
::  an event whose rule is expensive at every index: a monthly rule naming
::  64 weekday ordinals. A mole per index threw the rule's
::  memos away and made each index cost it again (112 s for 6144 of
::  them); one mole per batch keeps them, so the walk is a moment's work.
++  pricey
  |=  [txt=@t dom=(unit @ud)]
  ^-  event:cal
  :*  %timed  [[/lib/rules %rrule] (malt ~[['rrule' s+txt]]) at]
      ~  [%dur ~h1]  [dom ~]  ~
  ==
++  monthly-64
  ^-  @t
  =/  days=(list tape)  `(list tape)`~["MO" "TU" "WE" "TH" "FR" "SA" "SU"]
  =/  ords=(list tape)  `(list tape)`~["1" "2" "3" "4" "5" "-1" "-2" "-3" "-4" "-5"]
  =/  all=(list tape)
    =|  out=(list tape)
    |-  ^-  (list tape)
    ?~  ords  (flop out)
    =/  ds=(list tape)  days
    |-  ^-  (list tape)
    ?~  ds  ^$(ords t.ords)
    $(ds t.ds, out [(weld i.ords i.ds) out])
  %-  crip
  %+  weld  "FREQ=MONTHLY;BYDAY="
  `tape`(zing (join `tape`"," (scag 64 all)))
++  test-walk-expensive-rule-bounded
  =/  thru=@da  (add at (mul ~d365 700))
  =/  res  (inflate:cal (malt ~[[%e (pricey monthly-64 ~)]]) kind-for thru ~)
  ::  the walk ends on its fuel, and says where
  ;:  weld
    (expect !>((gth (lent (tap:on-order:cal order.res)) 1.000)))
    (expect !>((~(has by stops.res) %e)))
  ==
::  a walk that is mostly dead slots (a leap day that is a Monday, one
::  year in 28) ends at its work budget and says so, not silently: it
::  saw max-work indices, well short of the fuel of live ones
++  test-walk-work-budget-sets-stop
  =/  thru=@da  (add at (mul ~d365 50.000))
  =/  e=event:cal  (pricey 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29;BYDAY=MO' ~)
  =/  res  (inflate:cal (malt ~[[%e e]]) kind-for thru ~)
  =/  live=@ud  (lent (starts e thru))
  ;:  weld
    (expect !>((~(has by stops.res) %e)))
    (expect !>(&((gth live 500) (lth live max-live:cal))))
  ==
::  a costly rule the parser still reads: 62 month days against 8
::  ordinal weekdays is 496 slots in every month. It walks to its fuel in
::  moments, from an old start. Fewer month days against more weekdays
::  costs more, since each month then yields fewer slots.
++  test-walk-costly-accepted-rule-bounded
  =/  days=tape
    %-  zing
    %+  join  `tape`","
    %+  turn  (weld (gulf 1 31) (turn (gulf 1 31) |=(n=@ud (add n 100))))
    |=(n=@ud ?:((gth n 100) (weld "-" (a-co:co (sub n 100))) (a-co:co n)))
  =/  txt=@t
    (crip :(weld "FREQ=MONTHLY;BYMONTHDAY=" days ";BYDAY=1MO,2MO,3MO,4MO,-1MO,-2MO,-3MO,-4MO"))
  =/  e=event:cal  (pricey txt ~)
  =/  res  (inflate:cal (malt ~[[%e e]]) kind-for (add at (mul ~d365 2.000)) ~)
  ;:  weld
    (expect !>(?=(^ (parse:rr txt))))
    (expect !>((gth (lent (tap:on-order:cal order.res)) 1.000)))
  ==
::  a kind that crashes at one index leaves that index empty and the rest
::  of its batch as they were
++  test-moments-at-survives-a-crash
  =/  k=kind:rules:cal
    |=  [args=(map @t json) start=@da idx=@ud]
    ^-  (unit @da)
    ?:  =(2 idx)  !!
    `(add start (mul ~d1 idx))
  ;:  weld
    (expect-eq !>(~[`at `(add at ~d1) ~ `(add at ~d3)]) !>((moments-at:cal k ~ at (gulf 0 3))))
  ==
--
