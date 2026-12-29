::  Unit tests for /lib/rrule: what an RRULE reads as, and the caps that
::  keep a rule from anyone (a share peer, a feed, Google) from holding the
::  ship. Each cap is tested as a pair: at the cap, and one past it.
::
/+  *test, rr=rrule
|%
++  rule  |=(t=@t ^-(rule:rr (need (parse:rr t))))
::  a Monday, 10:00
++  s0  ~2026.11.2..10.00.00
::  "FREQ=DAILY;INTERVAL=00…01", exactly n bytes: a legal rule of any size
++  sized
  |=  n=@ud
  ^-  @t
  (crip (weld "FREQ=DAILY;INTERVAL=" (weld (reap (sub n 21) '0') "1")))
::  "FREQ=<f>;<key>=<v>,<v>,…", n times
++  listed
  |=  [f=tape key=tape v=tape n=@ud]
  ^-  @t
  %-  crip
  (zing `(list tape)`~["FREQ=" f ";" key "=" (zing (join "," (reap n v)))])
::
++  test-parse-reads-and-refuses
  ;:  weld
    (expect !>(?=(^ (parse:rr 'FREQ=DAILY'))))
    (expect !>(?=(^ (parse:rr 'freq=weekly;byday=MO,WE'))))
    ::  what is not read is refused, never guessed
    (expect !>(?=(~ (parse:rr 'FREQ=HOURLY'))))
    (expect !>(?=(~ (parse:rr 'FREQ=MONTHLY;BYSETPOS=1'))))
    (expect !>(?=(~ (parse:rr 'INTERVAL=2'))))
    (expect !>(?=(~ (parse:rr 'FREQ=YEARLY;BYDAY=20MO'))))
    ::  an INTERVAL of 0 is 1, not a rule that never moves
    (expect-eq !>(1) !>(interval:(rule 'FREQ=DAILY;INTERVAL=0')))
    (expect-eq !>(`3) !>(count:(rule 'FREQ=DAILY;COUNT=3')))
  ==
::
++  test-parse-text-cap
  ;:  weld
    (expect-eq !>(1.024) !>((met 3 (sized 1.024))))
    (expect !>(?=(^ (parse:rr (sized 1.024)))))
    (expect !>(?=(~ (parse:rr (sized 1.025)))))
  ==
::
++  test-parse-list-caps
  ;:  weld
    ::  a value named twice is one (MO,MO is one Monday), so a long list
    ::  of one value is one
    (expect-eq !>(1) !>((lent byday:(rule (listed "WEEKLY" "BYDAY" "MO" 65)))))
    (expect-eq !>(1) !>((lent bymonthday:(rule (listed "MONTHLY" "BYMONTHDAY" "1" 63)))))
    (expect !>(?=(^ (parse:rr 'FREQ=DAILY;BYMONTH=1,2,3,4,5,6,7,8,9,10,11,12'))))
    (expect !>(?=(~ (parse:rr 'FREQ=DAILY;BYMONTH=1,2,3,4,5,6,7,8,9,10,11,12,13'))))
    ::  70 slots a month at most: a weekday without an ordinal is five
    (expect !>(?=(^ (parse:rr 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR,SA,SU,1MO,2MO,3MO,4MO,5MO,1TU,2TU,3TU,4TU,5TU,1WE,2WE,3WE,4WE,5WE,1TH,2TH,3TH,4TH,5TH,1FR,2FR,3FR,4FR,5FR,1SA,2SA,3SA,4SA,5SA,1SU,2SU,3SU,4SU,5SU'))))
    (expect !>(?=(~ (parse:rr 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR,SA,SU,1MO,2MO,3MO,4MO,5MO,1TU,2TU,3TU,4TU,5TU,1WE,2WE,3WE,4WE,5WE,1TH,2TH,3TH,4TH,5TH,1FR,2FR,3FR,4FR,5FR,1SA,2SA,3SA,4SA,5SA,1SU,2SU,3SU,4SU,5SU,-1MO'))))
  ==
::  the same day named twice is one occurrence: the second is a slot with
::  none, so the next index is the next day
++  test-same-day-once
  =/  y  (rule 'FREQ=YEARLY;BYMONTH=1;BYDAY=MO,MO')
  =/  m  (rule 'FREQ=MONTHLY;BYMONTHDAY=30,-1')
  ;:  weld
    (expect-eq !>(`~2026.1.5..10.00.00) !>((occurrence:rr y ~2026.1.5..10.00.00 0)))
    (expect-eq !>(`~2026.1.12..10.00.00) !>((occurrence:rr y ~2026.1.5..10.00.00 1)))
    ::  April has 30 days: its 30th is also its last
    (expect-eq !>(`~2026.4.30..10.00.00) !>((occurrence:rr m ~2026.4.30..10.00.00 0)))
    (expect-eq !>(~) !>((occurrence:rr m ~2026.4.30..10.00.00 1)))
    (expect-eq !>(`~2026.5.30..10.00.00) !>((occurrence:rr m ~2026.4.30..10.00.00 2)))
  ==
::  a client's X- part is left out, not a reason to drop the series; a
::  DAILY with BYDAY and BYMONTHDAY (Friday the 13th) is monthly, so the
::  fourteen months between two of them are fourteen slots, not 427
::  days past the walk's run of dead ones
++  test-parse-x-parts-and-daily-by
  =/  f13  (rule 'FREQ=DAILY;BYDAY=FR;BYMONTHDAY=13')
  ;:  weld
    (expect !>(?=(^ (parse:rr 'FREQ=WEEKLY;BYDAY=MO;X-EVOLUTION-ENDDATE=20261231T000000Z'))))
    (expect-eq !>(%monthly) !>(freq.f13))
    (expect-eq !>(%weekly) !>(freq:(rule 'FREQ=DAILY;BYDAY=FR')))
    (expect-eq !>(`~2027.8.13..10.00.00) !>((occurrence:rr f13 ~2027.8.13..10.00.00 0)))
    (expect-eq !>(~) !>((occurrence:rr f13 ~2027.8.13..10.00.00 1)))
    (expect-eq !>(`~2028.10.13..10.00.00) !>((occurrence:rr f13 ~2027.8.13..10.00.00 14)))
  ==
::  a DAILY with BYMONTH and BYMONTHDAY (the 29th of February) is
::  yearly: three dead years between two, not 1,460 dead days
++  test-parse-daily-bymonth
  =/  f29  (rule 'FREQ=DAILY;BYMONTH=2;BYMONTHDAY=29')
  ;:  weld
    (expect-eq !>(%yearly) !>(freq.f29))
    (expect-eq !>(%daily) !>(freq:(rule 'FREQ=DAILY;BYMONTH=2')))
    (expect-eq !>(`~2028.2.29..10.00.00) !>((occurrence:rr f29 ~2028.2.29..10.00.00 0)))
    (expect-eq !>(~) !>((occurrence:rr f29 ~2028.2.29..10.00.00 1)))
    (expect-eq !>(`~2032.2.29..10.00.00) !>((occurrence:rr f29 ~2028.2.29..10.00.00 4)))
  ==
::
++  test-occurrences
  =/  wk  (rule 'FREQ=WEEKLY;BYDAY=MO,WE')
  =/  m31  (rule 'FREQ=MONTHLY;BYMONTHDAY=31')
  ;:  weld
    (expect-eq !>(`s0) !>((occurrence:rr wk s0 0)))
    (expect-eq !>(`(add s0 ~d2)) !>((occurrence:rr wk s0 1)))
    (expect-eq !>(`(add s0 ~d7)) !>((occurrence:rr wk s0 2)))
    ::  the 31st of a month that has none is a dead slot, not a moved one
    (expect-eq !>(`~2026.10.31..10.00.00) !>((occurrence:rr m31 ~2026.10.31..10.00.00 0)))
    (expect-eq !>(~) !>((occurrence:rr m31 ~2026.10.31..10.00.00 1)))
    (expect-eq !>(`~2026.12.31..10.00.00) !>((occurrence:rr m31 ~2026.10.31..10.00.00 2)))
    ::  nothing before the start, nothing after UNTIL
    (expect-eq !>(~) !>((occurrence:rr (rule 'FREQ=DAILY;UNTIL=20261103T000000Z') s0 1)))
  ==
::
++  test-count-counts-occurrences
  =/  m31  (rule 'FREQ=MONTHLY;BYMONTHDAY=31')
  =/  at  ~2026.10.31..10.00.00
  ;:  weld
    ::  three 31sts: Oct, Dec, Jan, so the bound is index 4 (Nov is dead)
    (expect-eq !>(4) !>((count-dom:rr m31 at 3)))
    (expect-eq !>(3) !>((dom-count:rr m31 at 4)))
    (expect-eq !>(5) !>((count-dom:rr (rule 'FREQ=DAILY') s0 5)))
    (expect-eq !>(5) !>((dom-count:rr (rule 'FREQ=DAILY') s0 5)))
  ==
::
++  test-count-cap
  =/  day  (rule 'FREQ=DAILY')
  ;:  weld
    ::  a COUNT past the cap walks to the cap and no further: 99999999999
    ::  would have held the ship for days
    (expect-eq !>(max-idx:rr) !>((count-dom:rr day s0 max-idx:rr)))
    (expect-eq !>(max-idx:rr) !>((count-dom:rr day s0 +(max-idx:rr))))
    (expect-eq !>(max-idx:rr) !>((count-dom:rr day s0 99.999.999.999)))
    (expect-eq !>(max-idx:rr) !>((dom-count:rr day s0 max-idx:rr)))
    (expect-eq !>(max-idx:rr) !>((dom-count:rr day s0 1.000.000.000.000.000)))
    (expect-eq !>((dec max-idx:rr)) !>((dom-count:rr day s0 (dec max-idx:rr))))
  ==
::
++  test-of-args-memo-is-of-args
  =/  a=(map @t json)  (malt ~[['rrule' s+'FREQ=WEEKLY;BYDAY=TU']])
  =/  b=(map @t json)  (malt ~[['rrule' s+'FREQ=HOURLY']])
  ;:  weld
    (expect-eq !>((of-args:rr a)) !>((of-args-memo:rr a)))
    (expect-eq !>((of-args:rr b)) !>((of-args-memo:rr b)))
    (expect !>(?=(^ (of-args-memo:rr a))))
  ==
::
++  test-until-forms-and-inclusive
  ;:  weld
    ::  date only (8), and a time without Z (15): both read, as UTC
    (expect-eq !>(~2026.11.3) !>((parse-until:rr '20261103')))
    (expect-eq !>(~2026.11.3..09.30.00) !>((parse-until:rr '20261103T093000')))
    (expect-eq !>(~2026.11.3..09.30.00) !>((parse-until:rr '20261103T093000Z')))
    (expect-eq !>(*@da) !>((parse-until:rr '2026110')))
    ::  UNTIL is inclusive: an occurrence exactly at it is kept
    (expect-eq !>(`(add s0 ~d1)) !>((occurrence:rr (rule 'FREQ=DAILY;UNTIL=20261103T100000Z') s0 1)))
    (expect-eq !>(~) !>((occurrence:rr (rule 'FREQ=DAILY;UNTIL=20261103T095959Z') s0 1)))
  ==
::
++  test-nth-weekday-edges
  ;:  weld
    ::  October 2026 has five Fridays and five Saturdays; the fifth
    ::  Saturday is its last day
    (expect-eq !>(`~2026.10.30) !>((nth-of-month:rr 2.026 10 --5 %fri)))
    (expect-eq !>(`~2026.10.31) !>((nth-of-month:rr 2.026 10 --5 %sat)))
    (expect-eq !>(~) !>((nth-of-month:rr 2.026 11 --5 %fri)))
    (expect-eq !>(~) !>((nth-of-month:rr 2.026 10 --6 %fri)))
    (expect-eq !>(`~2026.10.1) !>((nth-of-month:rr 2.026 10 -5 %thu)))
    (expect-eq !>(`~2026.10.30) !>((nth-of-month:rr 2.026 10 -1 %fri)))
  ==
::
++  test-negative-monthday
  ;:  weld
    (expect-eq !>(1) !>((resolve-dom:rr -31 31)))
    (expect-eq !>(0) !>((resolve-dom:rr -32 31)))
    (expect-eq !>(31) !>((resolve-dom:rr -1 31)))
    (expect-eq !>(5) !>((resolve-dom:rr --5 31)))
  ==
::
++  test-limits-on-daily
  ;:  weld
    ::  BYMONTH limits DAILY: the 30th and 31st of December are not in it
    =/  r  (rule 'FREQ=DAILY;BYMONTH=1')
    ;:  weld
      (expect-eq !>(~) !>((occurrence:rr r ~2026.12.30..10.00.00 0)))
      (expect-eq !>(`~2027.1.1..10.00.00) !>((occurrence:rr r ~2026.12.30..10.00.00 2)))
    ==
    ::  BYDAY limits a DAILY with an INTERVAL: every other day, Mondays only
    =/  r  (rule 'FREQ=DAILY;INTERVAL=2;BYDAY=MO')
    ;:  weld
      (expect-eq !>(`s0) !>((occurrence:rr r s0 0)))
      (expect-eq !>(~) !>((occurrence:rr r s0 1)))
      (expect-eq !>(`(add s0 ~d14)) !>((occurrence:rr r s0 7)))
    ==
    ::  BYMONTHDAY limits DAILY
    =/  r  (rule 'FREQ=DAILY;BYMONTHDAY=1')
    ;:  weld
      (expect-eq !>(~) !>((occurrence:rr r ~2026.11.30..10.00.00 0)))
      (expect-eq !>(`~2026.12.1..10.00.00) !>((occurrence:rr r ~2026.11.30..10.00.00 1)))
    ==
  ==
::
++  test-yearly-starts-on-its-start
  ::  the start's own day is occurrence 0, not a slot already passed
  =/  r  (rule 'FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=1,15')
  ;:  weld
    (expect-eq !>(`~2027.3.1..09.00.00) !>((occurrence:rr r ~2027.3.1..09.00.00 0)))
    (expect-eq !>(`~2027.3.15..09.00.00) !>((occurrence:rr r ~2027.3.1..09.00.00 1)))
    (expect-eq !>(`~2028.3.1..09.00.00) !>((occurrence:rr r ~2027.3.1..09.00.00 2)))
  ==
::  a MONTHLY rule naming 64 distinct weekday ordinals costs a lot per
::  index unless the candidates of a month are remembered; with them the
::  walk to the index cap takes a moment, not minutes
++  test-count-dom-bounds-work-per-step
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
  =/  txt=tape  (weld "FREQ=MONTHLY;BYDAY=" `tape`(zing (join `tape`"," (scag 64 all))))
  =/  r  (rule (crip txt))
  =/  got=@ud  (count-dom:rr r s0 99.999)
  =/  back=@ud  (dom-count:rr r s0 got)
  ;:  weld
    (expect-eq !>(max-idx:rr) !>(got))
    (expect !>((gth back 0)))
    (expect !>((lte back got)))
  ==
::  an ordinary rule keeps the whole index cap: seven weekdays, 5000
::  occurrences is well inside it
++  test-count-dom-ordinary-rule-unbounded
  =/  r  (rule 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR,SA,SU')
  =/  got=@ud  (count-dom:rr r s0 5.000)
  (expect !>(&((gte got 5.000) (lte got 10.000))))
::  a rule naming every day of the month keeps its COUNT: 4000 of them
::  are about 4075 indices (the 29th to 31st are dead in some months), and
::  an export reads a stored bound of 6000 indices back as the count it
::  holds, not a smaller one
++  test-count-keeps-every-day-of-month
  =/  r  (rule 'FREQ=MONTHLY;BYMONTHDAY=1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31')
  =/  dom=@ud  (count-dom:rr r s0 4.000)
  ;:  weld
    (expect-eq !>(4.000) !>((dom-count:rr r s0 dom)))
    (expect !>((gth (dom-count:rr r s0 6.000) 5.000)))
  ==
::  "1,2,…,n" or, for neg, "-1,-2,…,-n"
++  upto
  |=  [n=@ud neg=?]
  ^-  tape
  =/  l=(list tape)
    %+  turn  (gulf 1 n)
    |=(k=@ud ^-(tape ?:(neg (weld "-" (a-co:co k)) (a-co:co k))))
  (zing (join "," l))
::  the BY-lists multiply: every month day is checked against every BYDAY,
::  and a yearly rule does that for each of its months. A rule past 500
::  slots a month is not read, one an ordinary calendar writes (twelve
::  months of 31 days, of 25 weekdays) is.
++  test-parse-bounds-the-product
  =/  days=tape  :(weld (upto 31 |) "," (upto 31 &))
  =/  ords=tape  "1MO,2MO,3MO,4MO,-1MO,-2MO,-3MO,-4MO"
  =/  many=tape
    %-  zing
    %+  join  ","
    ^-  (list tape)
    %+  turn  (gulf 1 16)
    |=(k=@ud :(weld (a-co:co k) "MO," (a-co:co k) "TU," (a-co:co k) "WE," (a-co:co k) "TH"))
  =/  m12=tape  (upto 12 |)
  =/  is  |=(t=tape ?=(^ (parse:rr (crip t))))
  ;:  weld
    (expect !>((is :(weld "FREQ=YEARLY;BYMONTH=" m12 ";BYMONTHDAY=" (upto 31 |)))))
    (expect !>((is :(weld "FREQ=YEARLY;BYMONTH=" m12 ";BYDAY=MO,TU,WE,TH,FR"))))
    (expect !>((is :(weld "FREQ=MONTHLY;BYMONTHDAY=" days ";BYDAY=" ords))))
    (expect !>(!(is :(weld "FREQ=MONTHLY;BYMONTHDAY=" days ";BYDAY=" many))))
    (expect !>(!(is :(weld "FREQ=YEARLY;BYMONTH=" m12 ";BYDAY=" many))))
    (expect !>(!(is :(weld "FREQ=YEARLY;BYMONTHDAY=" days ";BYDAY=" ords))))
  ==
--
