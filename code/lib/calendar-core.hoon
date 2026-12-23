::  calendar-core: the calendar nexus's pure arms, moved out of
::  nex/calendar/app.hoon so the kit can test them (hoon-test-kit,
::  PLAYBOOK "Testing nexus code"). Nothing here waits, reads the tree,
::  or names a grubbery type; the nexus keeps a one-line alias for each.
::
/<  cal    /lib/calendar.hoon
/<  rules  /lib/rules.hoon
/<  pytz   /lib/pytz.hoon
/<  ics    /lib/ics.hoon
/<  rr     /lib/rrule.hoon
/<  dav    /lib/dav.hoon
/<  gcal   /lib/gcal.hoon
/<  k-every  /lib/rules/every.hoon
/<  k-once   /lib/rules/once.hoon
/<  k-rrule  /lib/rules/rrule.hoon
|%
::  +born: a new calendar, its seq starting where no earlier one of the
::  same id could have reached (milliseconds since 2020), so a sync token
::  from a calendar deleted and made again under the id is told apart
++  born
  |=  now=@da
  ^-  cal:cal
  =/  k=cal:cal  fresh-cal:cal
  k(seq (div (mul (sub now ~2020.1.1) 1.000) ~s1))
::  +kind-is: a calendar that exists and is of this kind
++  kind-is
  |=  [c=calendar:cal id=@ta kind=?(%local %google %caldav %ship)]
  ^-  ?
  =/  k=(unit cal:cal)  (~(get by cals.c) id)
  &(?=(^ k) =(kind kind.props.u.k))
::  +max-reach: how far ahead a cache is ever built (the horizon's cap)
++  max-reach  (mul 3.650 ~d1)
::  +by-uid: the keyed index as other apps read it, each ref under its
::  bare uid. The same UID in two calendars shows as two refs when they
::  differ; identical ones collapse into one, and one stop stands for
::  both (the map holds one per uid)
++  by-uid
  |=  ca=cache:cal
  ^-  cache:cal
  :+  thru.ca
    (~(gas by *(map eid:cal @da)) (turn ~(tap by stops.ca) |=([k=eid:cal d=@da] [uid:(unkey k) d])))
  %+  gas:on-order:cal  *order:cal
  %+  turn  (tap:on-order:cal order.ca)
  |=  [at=@da rs=(set ref:cal)]
  [at (~(run in rs) |=(r=ref:cal r(eid uid:(unkey eid.r))))]
::  +put-ev, +del-ev: an event by id into the calendar that holds it (the
::  one named home first, see +locate), or %default for a new one. The
::  entry's identity (uid, alarms, props) survives an edit; only the event
::  shape is replaced.
++  put-ev
  |=  [c=calendar:cal home=@ta id=@ta ev=event:cal]
  ^-  calendar:cal
  (put-ev-in c ~ home id ev)
::  +put-ev-in: like put-ev, into a named calendar (an unknown name falls
::  back to where the entry lives, or %default). An existing entry asked
::  into another calendar moves, override children and all: deleted from
::  the old, put into the new, less the old calendar's Google ids (they
::  would aim the new calendar's push at the old one's events). A move
::  onto a UID the other calendar holds changes nothing.
++  put-ev-in
  |=  [c=calendar:cal want=(unit @ta) home=@ta id=@ta ev=event:cal]
  ^-  calendar:cal
  =/  got=(unit [cid=@ta e=entry:cal])  (locate c home id)
  ::  a moved instance goes with its series or not at all: alone in
  ::  another calendar, its series would still skip it here
  =?  want  &(?=(^ got) ?=(^ (parent-of:cal e.u.got)))  ~
  ::  a move onto a UID the calendar already holds is refused: it would
  ::  overwrite that entry, and push the overwrite to its remote
  =/  to=(unit @ta)  (target-of c want home id)
  ?~  to  c
  =/  cid=@ta  u.to
  =/  move=?  &(?=(^ got) !=(cid.u.got cid))
  =/  kids=(list entry:cal)
    ?.  move  ~
    ?~  got  ~
    (turn (kids-of:cal (~(got by cals.c) cid.u.got) id) unhome)
  =?  c  move  (del-ev c ?~(got '' cid.u.got) id)
  =/  k=cal:cal  (fall (~(get by cals.c) cid) fresh-cal:cal)
  =/  e=entry:cal  ?~(got [ev id '' 0 ~ ~] e.u.got(event ev))
  =?  e  move  (unhome e)
  =.  k  (put-entry:cal k e)
  =.  k  (roll kids |=([ch=entry:cal acc=_k] (put-entry:cal acc ch)))
  c(cals (~(put by cals.c) cid k))
::  +unhome: an entry less the remote ids of the calendar it came from
++  unhome
  |=  e=entry:cal
  ^-  entry:cal
  e(props (skip props.e |=([key=@t *] =("X-GOOGLE-" (scag 9 (trip key))))))
::  +cal-arg: the poke's optional calendar name
++  cal-arg
  |=  jon=json
  ^-  (unit @ta)
  =/  v=@t  (gs jon 'cal')
  ?:(=('' v) ~ `(crip (trip v)))
++  del-ev
  |=  [c=calendar:cal home=@ta id=@ta]
  ^-  calendar:cal
  =/  got=(unit [cid=@ta e=entry:cal])  (locate c home id)
  ?~  got  c
  =/  k=cal:cal  (fall (~(get by cals.c) cid.u.got) fresh-cal:cal)
  c(cals (~(put by cals.c) cid.u.got (del-object k id)))
::  +del-object: an entry and its override children with it
++  del-object
  |=  [k=cal:cal u=uid:cal]
  ^-  cal:cal
  =/  kids=(list entry:cal)  (kids-of:cal k u)
  ::  the parent first: each child's delete then finds no parent to
  ::  stamp (and log) again
  =.  k  (del-entry:cal k u)
  (roll kids |=([ch=entry:cal acc=_k] (del-entry:cal acc uid.ch)))
::  +skips-of, +set-skips: an event's skipped indices, read and replaced
++  skips-of
  |=  ev=event:cal
  ^-  (set @ud)
  ?+(-.ev ~ %timed except.bound.ev, %allday except.bound.ev)
++  set-skips
  |=  [ev=event:cal ex=(set @ud)]
  ^-  event:cal
  ?-  -.ev
    ?(%date %todo)  ev
    %timed   ev(except.bound ex)
    %allday  ev(except.bound ex)
  ==
::  +add-skips: more skipped indices on an event with a recurrence
++  add-skips
  |=  [ev=event:cal got=(set @ud)]
  ^-  event:cal
  ?-  -.ev
    ?(%date %todo)  ev
    %timed   ev(except.bound (~(uni in except.bound.ev) got))
    %allday  ev(except.bound (~(uni in except.bound.ev) got))
  ==
::  +dav-password: up to 24 base-32 characters from entropy
++  dav-password
  |=  eny=@
  ^-  tape
  =/  raw=tape  (trip (scot %uv (end [3 15] eny)))
  =/  body=tape  (slag 2 raw)
  ::  ponytail: leading zero digits are dropped by scot, so this is
  ::  20-24 characters, not always 24
  (skip body |=(c=@t =('.' c)))
::  +dav-hash: a salted sha-256, as text
++  dav-hash
  |=  [salt=@t password=@t]
  ^-  @t
  (scot %ux (shax (rap 3 ~[salt ':' password])))
::  +dav-verb: the DAV verb. The runtime only passes GET/PUT/POST/HEAD/
::  DELETE/OPTIONS/CONNECT/TRACE, so a proxy sends the others as POST
::  with X-HTTP-Method-Override.
++  dav-verb
  |=  req=inbound-request:eyre
  ^-  @t
  =/  m=@t  method.request.req
  ?.  =('POST' m)  m
  =/  ov=(unit @t)  (get-header:http 'x-http-method-override' header-list.request.req)
  ?~  ov  m
  (crip (cuss (trip u.ov)))
::  +dav-authed: the owner's cookie, or Basic with a minted password
++  dav-authed
  |=  [req=inbound-request:eyre clients=json]
  ^-  ?
  ?:  authenticated.req  &
  =/  au=(unit @t)  (get-header:http 'authorization' header-list.request.req)
  ?~  au  |
  =/  t=tape  (trip u.au)
  ?.  (gte (lent t) 6)  |
  ?.  =("basic " (cass (scag 6 t)))  |
  =/  dec=(unit octs)  (de:base64:mimes:html (crip (slag 6 t)))
  ?~  dec  |
  =/  pair=tape  (trip q.u.dec)
  =/  at=(unit @ud)  (find ":" pair)
  ?~  at  |
  =/  password=@t  (crip (slag +(u.at) pair))
  ?:  =('' password)  |
  %+  lien  ?:(?=([%a *] clients) p.clients ~)
  |=  c=json
  =((gs c 'hash') (dav-hash (gs c 'salt') password))
::  +dav-rid: an override's RECURRENCE-ID prop, if it has one
++  dav-rid
  |=  ve=vevent:ics
  ^-  (unit [key=@t val=@t])
  (bind (get-prop:ics extra.ve 'RECURRENCE-ID') |=(p=prop:ics [k.p v.p]))
::  +lead-of: the VEVENT an object is kept by: the one without a
::  RECURRENCE-ID, or, in an object of overrides alone (an invitation to
::  one instance of someone else's series), the first of them
++  lead-of
  |=  ves=(list vevent:ics)
  ^-  (unit vevent:ics)
  =/  ps=(list vevent:ics)  (skip ves |=(v=vevent:ics ?=(^ (dav-rid v))))
  ?^  ps  `i.ps
  ?~(ves ~ `i.ves)
::  +alias-object: an object stored under a name that is not its UID (a
::  client's random filename for a UID that is not URL-safe, a peer's key)
::  is kept under that name, its own UID aside in X-GRUBBERY-UID, so GET,
::  DELETE and the listings all answer at the name the client used, and
::  the object still goes out with its own UID
++  alias-object
  |=  [ves=(list vevent:ics) key=@t]
  ^-  [ves=(list vevent:ics) extra=(list [@t @t])]
  =/  lead=(unit vevent:ics)  (lead-of ves)
  ?~  lead  [ves ~]
  =/  real=@t  uid.u.lead
  ?:  |(=('' real) =(key real))  [ves ~]
  [(turn ves |=(v=vevent:ics v(uid key))) ~[['X-GRUBBERY-UID' real]]]
::  +object-etags: an object's entries (the parent and its overrides) by
::  uid, as etags
++  object-etags
  |=  [k=cal:cal u=uid:cal]
  ^-  (map uid:cal etag:cal)
  =/  e=(unit entry:cal)  (~(get by entries.k) u)
  ?~  e  ~
  %-  ~(gas by *(map uid:cal etag:cal))
  (turn [u.e (kids-of:cal k u)] |=(x=entry:cal [uid.x etag.x]))
::  +with-extra: read props with the caller's own on top (a Google id,
::  say). Google ids read from a file are dropped: only a Google pull
::  says what the Google copy is.
++  with-extra
  |=  [props=(list [k=@t v=@t]) extra=(list [@t @t])]
  ^-  (list [k=@t v=@t])
  %+  weld  extra
  %+  skip  props
  |=  [key=@t *]
  ?|  =("X-GOOGLE-" (scag 9 (trip key)))
      ::  this ship's own bookkeeping, set only by the caller: from a
      ::  file it would hang the object on another event
      ?=(^ (find ~[key] `(list @t)`~['X-GRUBBERY-PARENT' 'X-GRUBBERY-KIDS' 'X-GRUBBERY-UID']))
      (lien extra |=([x=@t *] =(x key)))
  ==
::  +google-carry: the extra props for a write into calendar k over the
::  entry old: in a Google-linked calendar, a write that is not a Google
::  pull (a client's PUT, an import, a peer) keeps the entry's own
::  X-GOOGLE- props, which +with-extra drops from the file. Without them
::  the next push sends no If-Match (an edit made on Google meanwhile is
::  overwritten), turns Google's default reminders off and re-reads the
::  guests. A pull names its own, and they win.
++  google-carry
  |=  [k=cal:cal old=(unit entry:cal) extra=(list [@t @t])]
  ^-  (list [@t @t])
  =/  goo  |=(key=@t =("X-GOOGLE-" (scag 9 (trip key))))
  ?.  ?=(%google kind.props.k)  extra
  ?~  old  extra
  ?:  (lien extra |=([key=@t *] (goo key)))  extra
  (weld extra (skim props.u.old |=([key=@t *] (goo key))))
::  +keep-meta: a re-read event keeps what the file has no word for: meta
::  keys ICS does not carry, and a color or join link a client that knows
::  no COLOR or CONFERENCE left out. Name, note, location, tags, guests,
::  organizer and a task's priority are the file's (a client clears one
::  by leaving it out). ponytail: so a join link removed at the
::  source stays here until edited; make it the file's once clients all
::  carry it
++  keep-meta
  |=  [old=event:cal new=event:cal]
  ^-  event:cal
  =/  own=(set @t)  (sy ~['name' 'note' 'location' 'tags' 'guests' 'organizer' 'priority'])
  =/  kept=meta:cal
    %-  ~(uni by (malt (skip ~(tap by (meta-of:cal old)) |=([k=@t *] (~(has in own) k)))))
    (meta-of:cal new)
  ?-  -.new
    %timed   new(meta kept)
    %allday  new(meta kept)
    %date    new(meta kept)
    %todo    new(meta kept)
  ==
::  +props-rid-moment: a RECURRENCE-ID (an override's props, a read
::  VEVENT's extra) as the naive moment of its parent's series: one in UTC
::  or another zone is moved to the series' own (+series-wall:ics)
++  props-rid-moment
  |=  [props=(list [k=@t v=@t]) par=event:cal]
  ^-  (unit @da)
  =/  rid=(unit prop:ics)  (get-prop:ics props 'RECURRENCE-ID')
  ?~  rid  ~
  %+  bind  (when-of:ics k.u.rid v.u.rid)
  |=(w=when:ics (series-wall:ics w ?:(?=(%timed -.par) zone.par ~)))
++  dav-unquote
  |=  t=@t
  ^-  @t
  =/  s=tape  (trip t)
  =.  s  ?:(=("W/" (scag 2 s)) (slag 2 s) s)
  =.  s  ?:(&(!=(0 (lent s)) =('"' (snag 0 s))) (slag 1 s) s)
  =.  s  ?:(&(!=(0 (lent s)) =('"' (rear s))) (snip s) s)
  (crip s)
::  +dav-href-res: an href from a request body back to a resource
++  dav-href-res
  |=  h=tape
  ^-  dav-res
  ::  an absolute href (some clients send one) is its path; each segment
  ::  is percent-decoded here, as the request path is by +parse-url
  =/  segs=(list @ta)
    %+  turn  (skip (split:rr '/' (crip (norm-href h))) |=(t=@t =('' t)))
    |=(t=@t (crip (dec-seg:dav (trip t))))
  ?.  ?=([%apps %calendar %dav *] segs)  [%none ~]
  (dav-resolve t.t.t.segs)
::  +dav-res: what a dav path names
+$  dav-res
  $%  [%principal ~]
      [%home ~]
      [%calendar id=@ta]
      [%object id=@ta =uid:cal]
      [%none ~]
  ==
++  dav-resolve
  |=  rest=path
  ^-  dav-res
  ::  a trailing slash parses as an empty last segment
  =.  rest  (skip rest |=(s=@ta =('' s)))
  ?~  rest  [%principal ~]
  ?.  =(%cal i.rest)  [%none ~]
  ?~  t.rest  [%home ~]
  =/  id=@ta  i.t.rest
  ?~  t.t.rest  [%calendar id]
  ?^  t.t.t.rest  [%none ~]
  ::  the request path is percent-decoded already (+parse-url)
  =/  nm=tape  (trip i.t.t.rest)
  ::  strip a trailing .ics
  =/  n=@ud  (lent nm)
  =/  uid=tape  ?:(&((gte n 4) =(".ics" (slag (sub n 4) nm))) (scag (sub n 4) nm) nm)
  [%object id (crip uid)]
::  hrefs
++  dav-root  "/apps/calendar/dav/"
++  dav-cal-href  |=(id=@ta ^-(tape "{dav-root}cal/{(enc-seg:dav (trip id))}/"))
++  dav-obj-href
  |=  [id=@ta =uid:cal]
  ^-  tape
  "{(dav-cal-href id)}{(enc-seg:dav (trip uid))}.ics"
::  +dav-props-for: the props of a resource, by local name
++  dav-props-for
  |=  [our=@p c=calendar:cal res=dav-res]
  ^-  (list [n=@tas p=prop:dav])
  ?-    -.res
      %none  ~
      %principal
    :~  [%resourcetype (d-el:dav %resourcetype ~[(d-el:dav %collection ~) (d-el:dav %principal ~)])]
        [%displayname (d-el:dav %displayname ~[(tx:dav (scow %p our))])]
        [%'current-user-principal' (d-el:dav %'current-user-principal' ~[(href:dav dav-root)])]
        [%'principal-URL' (d-el:dav %'principal-URL' ~[(href:dav dav-root)])]
        [%'calendar-home-set' (c-el:dav %'calendar-home-set' ~[(href:dav "{dav-root}cal/")])]
        [%'calendar-user-address-set' (c-el:dav %'calendar-user-address-set' ~[(href:dav dav-root)])]
    ==
      %home
    :~  [%resourcetype (d-el:dav %resourcetype ~[(d-el:dav %collection ~)])]
        [%displayname (d-el:dav %displayname ~[(tx:dav "Calendars")])]
        [%'current-user-principal' (d-el:dav %'current-user-principal' ~[(href:dav dav-root)])]
    ==
      %calendar
    =/  k=(unit cal:cal)  (~(get by cals.c) id.res)
    ?~  k  ~
    =/  tok=tape  "{dav-root}sync/{(a-co:co seq.u.k)}"
    :~  [%resourcetype (d-el:dav %resourcetype ~[(d-el:dav %collection ~) (c-el:dav %calendar ~)])]
        [%displayname (d-el:dav %displayname ~[(tx:dav (trip name.props.u.k))])]
        [%'calendar-color' (el:dav [%'A' %'calendar-color'] ~[(tx:dav (trip color.props.u.k))])]
        [%'supported-calendar-component-set' (c-el:dav %'supported-calendar-component-set' ~[[[[%'C' %comp] [[%name "VEVENT"] ~]] ~] [[[%'C' %comp] [[%name "VTODO"] ~]] ~]])]
        [%getctag (el:dav [%'CS' %getctag] ~[(tx:dav (a-co:co seq.u.k))])]
        [%'sync-token' (d-el:dav %'sync-token' ~[(tx:dav tok)])]
        [%'current-user-principal' (d-el:dav %'current-user-principal' ~[(href:dav dav-root)])]
        [%owner (d-el:dav %owner ~[(href:dav dav-root)])]
        :-  %'supported-report-set'
        %+  d-el:dav  %'supported-report-set'
        %+  turn  `(list @tas)`~[%'calendar-query' %'calendar-multiget' %'sync-collection']
        |=  r=@tas
        (d-el:dav %'supported-report' ~[(d-el:dav %report ~[?:(=(%'sync-collection' r) (d-el:dav r ~) (c-el:dav r ~))])])
        :-  %'current-user-privilege-set'
        %+  d-el:dav  %'current-user-privilege-set'
        ~[(d-el:dav %privilege ~[(d-el:dav %read ~)]) (d-el:dav %privilege ~[(d-el:dav %write ~)])]
    ==
      %object
    =/  k=(unit cal:cal)  (~(get by cals.c) id.res)
    ?~  k  ~
    =/  e=(unit entry:cal)  (~(get by entries.u.k) uid.res)
    ?~  e  ~
    :~  [%resourcetype (d-el:dav %resourcetype ~)]
        [%getetag (d-el:dav %getetag ~[(tx:dav "\"{(trip etag.u.e)}\"")])]
        [%getcontenttype (d-el:dav %getcontenttype ~[(tx:dav "text/calendar; charset=utf-8; component={?:(?=(%todo -.event.u.e) "VTODO" "VEVENT")}")])]
    ==
  ==
::  +dav-response: one <response> for a resource, filtered to the asked props
++  dav-response
  |=  [our=@p c=calendar:cal res=dav-res h=tape asked=(list @tas)]
  ^-  manx
  =/  have=(list [n=@tas p=prop:dav])  (dav-props-for our c res)
  ?~  asked
    (response:dav h (turn have |=([* p=prop:dav] p)) ~)
  =/  found=(list prop:dav)
    %+  murn  `(list @tas)`asked
    |=  n=@tas
    =/  got=(list [n=@tas p=prop:dav])  (skim have |=([m=@tas *] =(m n)))
    ?~(got ~ `p.i.got)
  =/  missing=(list @tas)
    (skip `(list @tas)`asked |=(n=@tas (lien have |=([m=@tas *] =(m n)))))
  (response:dav h found missing)
::  +dav-is-child: an override entry; never listed on its own
++  dav-is-child  |=(e=entry:cal ?=(^ (parent-of:cal e)))
++  google-defaults
  ^-  json
  %-  pairs:enjs:format
  :~  ['client_id' s+'']
      ['client_secret' s+'']
      ['auth_url' s+'https://accounts.google.com/o/oauth2/v2/auth']
      ['token_url' s+'https://oauth2.googleapis.com/token']
      ['api_base' s+'https://www.googleapis.com']
      ['tick_min' (numb:enjs:format 5)]
  ==
::  +endpoint-ok: a Google endpoint the settings may name: Google's own,
::  over https, or this machine (the gates' fake Google). The refresh
::  token and client secret go to token_url, so not just anywhere.
++  endpoint-ok
  |=  u=@t
  ^-  ?
  =/  t=tape  (trip u)
  =/  tls=?  =("https://" (scag 8 t))
  =/  rest=(unit tape)
    ?:  tls  `(slag 8 t)
    ?:  =("http://" (scag 7 t))  `(slag 7 t)
    ~
  ?~  rest  |
  =/  host=tape  (scag (fall (find "/" u.rest) (lent u.rest)) u.rest)
  ::  a user part (google.com@elsewhere) names elsewhere
  ?^  (find "@" host)  |
  =/  name=tape  (scag (fall (find ":" host) (lent host)) host)
  ?|  &(tls ?=(^ (find ~[name] `(list tape)`~["oauth2.googleapis.com" "www.googleapis.com" "accounts.google.com"])))
      =("localhost" name)
      =("127.0.0.1" name)
  ==
++  form-body
  |=  kvs=(list [k=tape v=tape])
  ^-  octs
  %-  as-octs:mimes:html
  %-  crip
  %-  sep-join:rr
  :-  "&"
  (turn kvs |=([k=tape v=tape] "{k}={(enc-seg:dav v)}"))
::  +suppressed: the log rows a sync pass itself wrote, as [uid key],
::  from the row. The push skips exactly those; nothing else.
++  suppressed
  |=  row=json
  ^-  (set [@t @ud])
  %-  ~(gas in *(set [@t @ud]))
  %+  murn  (arr:gcal row 'suppressed')
  |=  j=json
  ^-  (unit [@t @ud])
  ?.  ?=([%a *] j)  ~
  ?.  ?=([* * ~] p.j)  ~
  =/  u=json  i.p.j
  =/  k=json  i.t.p.j
  ?.  &(?=([%s *] u) ?=([%n *] k))  ~
  `[p.u (fall (rush p.k dem) 0)]
::  +suppress-json: the set back to the row, pruned of rows the
::  watermark has passed
++  suppress-json
  |=  [sup=(set [@t @ud]) floor=@ud]
  ^-  json
  :-  %a
  %+  turn  (skip ~(tap in sup) |=([* key=@ud] (lte key floor)))
  |=([u=@t key=@ud] `json`[%a ~[s+u (numb:enjs:format key)]])
::  +since-log: the log rows past a watermark, oldest first
++  since-log
  |=  [k=cal:cal since=@ud]
  ^-  (list [key=@ud val=logent:cal])
  (tap:on-log:cal (lot:on-log:cal log.k `since ~))
::  +wrote-between: the log rows in (from, to], as [uid key]
++  wrote-between
  |=  [k=cal:cal from=@ud to=@ud]
  ^-  (set [@t @ud])
  %-  ~(gas in *(set [@t @ud]))
  %+  murn  (since-log k from)
  |=([key=@ud val=logent:cal] ?.((lte key to) ~ `[uid.val key]))
::  +pending-uids: the uids with a local change the push has not sent
::  yet: log rows above the watermark that no pass wrote itself
++  pending-uids
  |=  [k=cal:cal since=@ud sup=(set [@t @ud])]
  ^-  (set uid:cal)
  %-  ~(gas in *(set uid:cal))
  %+  murn  (since-log k since)
  |=([key=@ud val=logent:cal] ?:((~(has in sup) [uid.val key]) ~ `uid.val))
::  +rows-of: the rows above the watermark for these uids. A pull that
::  let the remote win for a uid suppresses the local change it
::  replaced, so the push does not undo the remote's win.
++  rows-of
  |=  [k=cal:cal since=@ud uids=(set uid:cal)]
  ^-  (set [@t @ud])
  %-  ~(gas in *(set [@t @ud]))
  %+  murn  (since-log k since)
  |=([key=@ud val=logent:cal] ?.((~(has in uids) uid.val) ~ `[uid.val key]))
::  +child-row: a log row of an override child. A live entry says so in
::  its props. A deleted one was named <parent>#<recurrence-id>, and its
::  parent is here or went in the same rows (logged); a real UID with a #
::  in it names no such parent, and is an object of its own.
++  child-row
  |=  [k=cal:cal u=uid:cal logged=(set uid:cal)]
  ^-  ?
  =/  e=(unit entry:cal)  (~(get by entries.k) u)
  ?^  e  ?=(^ (parent-of:cal u.e))
  =/  t=tape  (flop (trip u))
  =/  at=(unit @ud)  (find "#" t)
  ?~  at  |
  =/  par=@t  (crip (flop (slag +(u.at) t)))
  |((~(has by entries.k) par) (~(has in logged) par))
::  +changes-since: what a push sends: the latest change per object past
::  the watermark, the pass's own rows left out. A child's change is its
::  parent's too (+restamp:cal re-logs the parent), so child rows go.
++  changes-since
  |=  [k=cal:cal since=@ud sup=(set [@t @ud])]
  ^-  (list [uid:cal ?(%put %del)])
  =/  rows=(list [key=@ud val=logent:cal])  (since-log k since)
  =/  logged=(set uid:cal)  (~(gas in *(set uid:cal)) (turn rows |=([* val=logent:cal] uid.val)))
  %~  tap  by
  %+  roll  rows
  |=  [[key=@ud val=logent:cal] acc=(map uid:cal ?(%put %del))]
  ?:  |((~(has in sup) [uid.val key]) (child-row k uid.val logged))  acc
  (~(put by acc) uid.val kind.val)
::  +omap: a json object's map, or none
++  omap  |=(j=json ^-((map @t json) ?:(?=([%o *] j) p.j ~)))
::  +row-put: fields onto a sync row
++  row-put
  |=  [row=json kvs=(list [@t json])]
  ^-  json
  ?.  ?=([%o *] row)  row
  [%o (~(gas by p.row) kvs)]
::  +row-merge: a pass's row onto the row as the file holds it now. A
::  field is written only while the file still holds a value the pass
::  knew it by (bases: the row it started from, what its pull saved);
::  one another writer changed meanwhile stays theirs: an unlink and a
::  new link under the same id, a mode the host changed, a retry the
::  owner asked for
++  row-merge
  |=  [bases=(list json) row=json now=json]
  ^-  json
  =/  r=(map @t json)  (omap row)
  =/  n=(map @t json)  (omap now)
  =/  bs=(list (map @t json))  (turn bases omap)
  =/  keys=(set @t)
    %+  roll  bs
    |=([b=(map @t json) acc=_(~(uni in ~(key by r)) ~(key by n))] (~(uni in acc) ~(key by b)))
  :-  %o
  %-  ~(rep in keys)
  |=  [k=@t acc=_n]
  =/  rk=(unit json)  (~(get by r) k)
  ?:  =(rk (~(get by n) k))  acc
  ?.  (lien bs |=(b=(map @t json) =((~(get by b) k) (~(get by n) k))))  acc
  ?~(rk (~(del by acc) k) (~(put by acc) k u.rk))
::  +google-stop: a status that ends a push and keeps the watermark: no
::  answer, a server error, auth, a rate limit. Any other refusal (a
::  read-only calendar's 403, say) is that change's alone, logged.
++  google-stop
  |=  [status=@ud res=json]
  ^-  ?
  ?:  |(=(0 status) (gte status 500) =(429 status) =(401 status))  &
  ?.  =(403 status)  |
  =/  errs=(list json)  (arr:gcal (obj:gcal res 'error') 'errors')
  =/  why=@t  ?~(errs '' (gs i.errs 'reason'))
  ?=(^ (find ~[why] `(list @t)`~['rateLimitExceeded' 'userRateLimitExceeded' 'quotaExceeded' 'dailyLimitExceeded']))
++  dav-origin
  |=  url=@t
  ^-  tape
  =/  t=tape  (trip url)
  =/  at=(unit @ud)  (find "//" t)
  ?~  at  ""
  =/  rest=tape  (slag (add 2 u.at) t)
  =/  sl=(unit @ud)  (find "/" rest)
  ?~(sl t (scag (add (add 2 u.at) u.sl) t))
::  +dav-href-path: an href from a response as a path: an absolute URI
::  loses its scheme and authority; one with a control character is
::  refused (~) rather than welded into a request line
++  dav-href-path
  |=  h=tape
  ^-  (unit tape)
  ::  pretty-printed XML may wrap an href in whitespace
  =.  h  (flop (skip-ws:dav (flop (skip-ws:dav h))))
  ?:  (lien h |=(c=@t |((lth c 32) =(127 c))))  ~
  =/  low=tape  (cass h)
  =/  pre=@ud
    ?:  =("https://" (scag 8 low))  8
    ?:  =("http://" (scag 7 low))  7
    0
  ?:  =(0 pre)  `h
  =/  rest=tape  (slag pre h)
  =/  sl=(unit @ud)  (find "/" rest)
  ?~(sl `"/" `(slag u.sl rest))
++  hdr-of
  |=  [headers=(list [@t @t]) name=@t]
  ^-  @t
  ::  in any case: a server may send ETag where we ask for etag
  =/  low=tape  (cass (trip name))
  |-
  ?~  headers  ''
  ?:  =(low (cass (trip -.i.headers)))  +.i.headers
  $(headers t.headers)
::  +response-href: an object's href from a <response>, as a path; ~ for
::  the collection itself or anything that is not an .ics
++  response-href
  |=  r=manx
  ^-  (unit tape)
  =/  h=(unit manx)  (kid:dav r %href)
  ?~  h  ~
  =/  hp=(unit tape)  (dav-href-path (text:dav u.h))
  ?~  hp  ~
  =/  n=@ud  (lent u.hp)
  ?.  &((gte n 4) =(".ics" (slag (sub n 4) u.hp)))  ~
  hp
++  with-slash  |=(t=tape ^-(tape ?:(&(?=(^ t) =('/' (rear t))) t (snoc t '/'))))
++  norm-href  |=(h=tape ^-(tape (fall (dav-href-path h) h)))
::  the calendar desk's instance lives at the same path on every ship
++  cal-instance  `path`/apps/shell/desks/'calendar.desk'/desk/data/'calendar.calendar_app'
::  +group-name: a usergroup per shared calendar and mode; the id is
::  made safe for a term
++  group-name
  |=  [id=@ta mode=@t]
  ^-  @t
  =/  safe=tape
    %+  turn  (trip id)
    |=(c=@t ?:(|(&((gte c 'a') (lte c 'z')) &((gte c '0') (lte c '9')) =('-' c)) c '-'))
  (crip "cal-{safe}-{(trip mode)}")
::  +cal-groups: the /calendar/ key of our groups.json, made whole from
::  shares.json. The shell runs these groups for us under /calendar/.
::  Per shared calendar, a read group (every ship it is shared with) and
::  an edit group (the ships that may edit). Roads are relative to our
::  root. A calendar shared with no ship has no groups.
++  cal-groups
  |=  shares=json
  ^-  json
  :-  %o
  %-  ~(gas by *(map @t json))
  %-  zing
  %+  turn  ~(tap by (omap shares))
  |=  [cid=@t mine=json]
  ^-  (list [@t json])
  =/  id=@ta  (crip (trip cid))
  =/  ships=(list [s=@t mode=@t])
    %+  murn  ~(tap by (omap mine))
    |=  [s=@t v=json]
    ^-  (unit [s=@t mode=@t])
    ?.  ?=([%s *] v)  ~
    =/  p=(unit @p)  (slaw %p s)
    ?~  p  ~
    `[(scot %p u.p) p.v]
  =/  readers=(list @t)  (sort (turn ships head) aor)
  =/  editors=(list @t)
    (sort (murn ships |=([s=@t mode=@t] ?.(=('edit' mode) ~ `s))) aor)
  ::  the whole file, and the folder a peer reads a change from
  =/  peek=json
    a+~[s+(crip "/shares/{(trip id)}.json") s+(crip "/shares/{(trip id)}/")]
  =/  grp
    |=  [who=(list @t) poke=(list json)]
    ^-  json
    %-  pairs:enjs:format
    :~  ['members' a+(turn who |=(s=@t s+s))]
        ['make' a+~]
        ['poke' a+poke]
        ['peek' peek]
    ==
  %+  weld
    ?~(readers ~ [(group-name id 'read') (grp readers ~)]~)
  ?~(editors ~ [(group-name id 'edit') (grp editors ~[s+'/calendar.calendar'])]~)
::  +put-cal-groups: our groups.json with its /calendar/ key made from
::  shares.json. Every other key stays as it was. The key stands even
::  with nothing shared, so what the app asks the owner for holds still.
++  put-cal-groups
  |=  [cur=json shares=json]
  ^-  json
  [%o (~(put by (omap cur)) '/calendar/' (cal-groups shares))]
::  +put-inbox-road: our groups.json with its /public key: any ship may
::  poke our shares.sig. Every other key stays as it was.
++  put-inbox-road
  |=  cur=json
  ^-  json
  =/  pub=json
    %-  pairs:enjs:format
    :~  ['make' a+~]
        ['poke' a+~[s+'/shares.sig']]
        ['peek' a+~]
    ==
  [%o (~(put by (omap cur)) '/public' pub)]
::  +ship-read-only: a calendar shared with us read-only takes no edits here
++  ship-read-only
  |=  [c=calendar:cal id=@ta]
  ^-  ?
  =/  k=(unit cal:cal)  (~(get by cals.c) id)
  ?~  k  |
  ?.  ?=(%ship kind.props.u.k)  |
  =/  r=(unit @t)  remote.props.u.k
  ?~  r  |
  ::  the mode rides in remote as "<host>/<cal>#<mode>"
  =/  t=tape  (flop (trip u.r))
  =/  at=(unit @ud)  (find "#" t)
  ?~(at | =("read" (flop (scag u.at t))))
::  +share-object-name: an object's file in a share's folder, named by a
::  hash of its uid (a uid can hold any character a file name cannot)
++  share-object-name
  |=  u=@t
  ^-  @ta
  (crip (weld ((x-co:co 32) (sham u)) ".json"))
::  +share-base-ok: may a peer's edit (or delete) of uid go in? Yes when
::  it names no base (a new object, or a peer on older code, which is
::  last-writer-wins as before), or when the host's copy is still the
::  version it names, or the one this peer's own last write left (the
::  host keeps a peer's object in its own words, so its etag is one the
::  peer never sees). No when the host deleted it since.
++  share-base-ok
  |=  [writes=json cid=@ta u=@t peer=@p base=@t cur=(unit @t)]
  ^-  ?
  ?:  =('' base)  &
  ?~  cur  |
  ?|  =(u.cur base)
      =(u.cur (gs (obj:gcal (obj:gcal writes cid) u) (scot %p peer)))
  ==
::  +share-tag: an object's version as its peers see it (cur above, and
::  the etag a share publishes): the event and its moved instances, less
::  the Google stamps and the kids' hash, which a push to Google moves.
::  A peer's edit made over a stamp is no edit over a change. The kids
::  are a set, so their order is no version
++  share-tag
  |=  [e=entry:cal kids=(list entry:cal)]
  ^-  @t
  =/  bare
    |=  x=entry:cal
    :+  event.x  alarms.x
    (skip props.x |=([key=@t *] |(=("X-GOOGLE-" (scag 9 (trip key))) =('X-GRUBBERY-KIDS' key))))
  (scot %uv (sham [(bare e) (silt (turn kids bare))]))
::  +new-id-ok: an id a client picked for a new event: text a key can
::  hold (no slash, no #, which names an override child, no control
::  characters, at most 255 bytes) that no calendar holds yet
++  new-id-ok
  |=  [c=calendar:cal id=@t]
  ^-  ?
  ?&  (key-ok id)
      (lte (met 3 id) 255)
      !(lien (trip id) |=(ch=@t =('/' ch)))
      ?=(~ (find-entry:cal c id))
  ==
::  +key-ok: a key another ship names (a peer's object, a host's
::  invitation): not empty, no #, no control characters, at most 1 KiB.
::  A slash is let through: some UIDs are URLs
++  key-ok
  |=  id=@t
  ^-  ?
  ?&  !=('' id)
      (lte (met 3 id) 1.024)
      !(lien (trip id) |=(ch=@t |(=('#' ch) (lth ch 32) =(127 ch))))
  ==
::  +has-objects: a share file or index that names its objects (maybe
::  none), as opposed to one that could not be read
++  has-objects
  |=  j=json
  ^-  ?
  ?=([~ %o *] (~(get by (omap j)) 'objects'))
::  +late-reach: the longest alarm set after a start or an end (31 days
::  at most): how far back the reminders fiber looks for occurrences
::  whose alarm is yet to fire
++  late-reach
  |=  c=calendar:cal
  ^-  @dr
  %+  min  ~d31
  %+  roll  ~(val by cals.c)
  |=  [k=cal:cal acc=@dr]
  ::  each inner roll goes on from the outer one's running value (_acc)
  %+  roll  ~(val by entries.k)
  |=  [e=entry:cal a=_acc]
  %+  roll  alarms.e
  |=  [al=alarm:cal b=_a]
  ?.  ?=(%off -.trigger.al)  b
  ?.  late.trigger.al  b
  (max b d.trigger.al)
::  +target-of: the calendar +put-ev-in puts an edit in: the one wanted,
::  when it exists, else the entry's own (else default). ~ when that is
::  a move onto a UID the target already holds, which is refused
++  target-of
  |=  [c=calendar:cal want=(unit @ta) home=@ta id=@ta]
  ^-  (unit @ta)
  =/  got=(unit [cid=@ta e=entry:cal])  (locate c home id)
  =/  cid=@ta
    ?:  &(?=(^ want) (~(has by cals.c) u.want))  u.want
    ?~(got %default cid.u.got)
  =/  move=?  &(?=(^ got) !=(cid.u.got cid))
  ?:  &(move (~(has by entries:(fall (~(get by cals.c) cid) fresh-cal:cal)) id))  ~
  `cid
::  +locate: an entry by id, in the calendar named home when it holds one
::  (the same UID can live in two calendars), else in whichever does
++  locate
  |=  [c=calendar:cal home=@ta id=@ta]
  ^-  (unit [cid=@ta e=entry:cal])
  =/  k=(unit cal:cal)  (~(get by cals.c) home)
  =/  e=(unit entry:cal)  ?~(k ~ (~(get by entries.u.k) id))
  ?^  e  `[home u.e]
  (find-entry:cal c id)
::  +event-of: one event by id, as +locate finds it
++  event-of
  |=  [c=calendar:cal home=@ta id=@ta]
  ^-  (unit event:cal)
  (bind (locate c home id) |=([* e=entry:cal] event.e))
::  +keyed: every live entry keyed <calendar>/<uid>, so the same UID in two
::  calendars is two events, each shown and each addressed through its
::  own calendar. A cancelled one (STATUS:CANCELLED) is not shown.
++  keyed
  |=  c=calendar:cal
  ^-  (map eid:cal entry:cal)
  %-  ~(gas by *(map eid:cal entry:cal))
  %-  zing
  %+  turn  ~(tap by cals.c)
  |=  [id=@ta k=cal:cal]
  %+  murn  ~(tap by entries.k)
  |=  [u=uid:cal e=entry:cal]
  ^-  (unit [eid:cal entry:cal])
  ?:  (cancelled e)  ~
  `[(crip "{(trip id)}/{(trip u)}") e]
++  keyed-events  |=(c=calendar:cal (~(run by (keyed c)) |=(e=entry:cal event.e)))
::  +unkey: a <calendar>/<uid> key back to its halves (calendar ids have no
::  slash). A key from a cache made before calendars were in it is a uid.
++  unkey
  |=  key=eid:cal
  ^-  [cid=@ta =uid:cal]
  =/  t=tape  (trip key)
  =/  at=(unit @ud)  (find "/" t)
  ?~  at  ['' key]
  [(crip (scag u.at t)) (crip (slag +(u.at) t))]
::  +cancelled: an entry its source marked STATUS:CANCELLED
++  cancelled
  |=  e=entry:cal
  ^-  ?
  =/  st=(unit prop:ics)  (get-prop:ics props.e 'STATUS')
  &(?=(^ st) =('CANCELLED' v.u.st))
::  +ev-kind: the recurrence kind name, or 'date'
::
++  ev-kind
  |=  e=event:cal
  ^-  @t
  ?-(-.e %date 'date', %todo 'todo', %timed name.kind.recur.e, %allday name.kind.recur.e)
++  gs
  |=  [jon=json k=@t]
  ^-  @t
  ?.  ?=([%o *] jon)  ''
  =/  j=(unit json)  (~(get by p.jon) k)
  ?:(?=([~ %s *] j) p.u.j '')
::
++  gn
  |=  [jon=json k=@t]
  ^-  (unit @ud)
  ?.  ?=([%o *] jon)  ~
  =/  j=(unit json)  (~(get by p.jon) k)
  ?~  j  ~
  ?.  ?=([%n *] u.j)  ~
  (rush p.u.j dem)
::
++  ms-to-da  |=(ms=@ud `@da`(add ~1970.1.1 (div (mul ms ~s1) 1.000)))
::  +gm: a moment from unix ms under key k, below zero before 1970
::  (+ms-json:cal)
++  gm
  |=  [jon=json k=@t]
  ^-  (unit @da)
  ?.  ?=([%o *] jon)  ~
  =/  j=(unit json)  (~(get by p.jon) k)
  ?.  ?=([~ %n *] j)  ~
  =/  t=tape  (trip p.u.j)
  ?.  ?=([%'-' *] t)  (bind (rush p.u.j dem) ms-to-da)
  =/  n=(unit @ud)  (rush (crip t.t) dem)
  ?~  n  ~
  =/  back=@dr  (div (mul u.n ~s1) 1.000)
  ::  no earlier than time's start (the bunt of @da is 2000, not that)
  ?:  (gth back `@`~1970.1.1)  ~
  `(sub ~1970.1.1 back)
++  da-to-ms  da-to-ms:cal
::
++  ms-arg
  |=  [args=quay:eyre k=@t]
  ^-  (unit @da)
  =/  v=(unit @t)  (get-key:kv:html-utils k args)
  ?~  v  ~
  (bind (rush u.v dem) ms-to-da)
::
::  +cross-site: a request another site's page made, as the browser
::  says (Sec-Fetch-Site). One without the header (curl, the gates, an
::  old browser) is not refused.
++  cross-site
  |=  req=inbound-request:eyre
  ^-  ?
  =/  site=(unit @t)  (get-header:http 'sec-fetch-site' header-list.request.req)
  ?=([~ ?(%'cross-site' %'same-site')] site)
::  +lead-pushes: one push per due timed occurrence. The tag is
::  eid+idx so a re-send replaces rather than stacks.
++  lead-pushes
  |=  [due=(list ref:cal) events=(map eid:cal event:cal) now=@da]
  ^-  (list [name=@t body=@t tag=@t])
  %+  murn  due
  |=  r=ref:cal
  ^-  (unit [name=@t body=@t tag=@t])
  =/  ev=(unit event:cal)  (~(get by events) eid.r)
  ?.  &(?=(^ ev) ?=(%timed -.u.ev))  ~
  =/  mins=@ud  (div ?:((gth l.span.r now) (sub l.span.r now) 0) ~m1)
  :-  ~
  :+  (meta-str:cal (meta-of:cal u.ev) 'name')
    (crip ?:(=(0 mins) "starting now" "in {(scow %ud mins)} min"))
  (crip "cal-{(trip eid.r)}-{(scow %ud idx.r)}")
::  +alarm-pushes: the alarms due in (from, now], as pushes. tag
::  cal-<uid>-<idx>-<n> for a relative alarm n of occurrence idx,
::  cal-<uid>-a-<n> for an absolute one (it belongs to the entry).
++  alarm-pushes
  |=  [ahead=(list ref:cal) entries=(map eid:cal entry:cal) from=@da now=@da zone=(unit @t)]
  ^-  (list [name=@t body=@t tag=@t])
  =/  in-win  |=(at=@da &((gth at from) (lte at now)))
  =/  rel=(list [name=@t body=@t tag=@t])
    %-  zing
    %+  turn  ahead
    |=  r=ref:cal
    ^-  (list [name=@t body=@t tag=@t])
    =/  en=(unit entry:cal)  (~(get by entries) eid.r)
    ?~  en  ~
    =/  name=@t  (meta-str:cal (meta-of:cal event.u.en) 'name')
    ::  a task's relative alarm counts from its due moment (RFC 5545
    ::  3.8.6.3), not from the day it sits on; an all-day occurrence's
    ::  from midnight where the calendar is, not in UTC
    =/  local  |=(d=@da (fall (fall (mole |.((place:rules zone d))) ~) d))
    =/  [at=@da end=@da]
      ?:  ?=(%todo -.event.u.en)
        ::  a due date with no clock is that day where the calendar is
        =/  d=@da  (fall due.event.u.en l.span.r)
        ?:(=(0 (mod d ~d1)) [(local d) (local d)] [d d])
      ?.  (all-day:cal event.u.en)  [l.span.r r.span.r]
      [(local l.span.r) (local r.span.r)]
    =/  mins=@ud  (div ?:((gth at now) (sub at now) 0) ~m1)
    =/  body=@t  (crip ?:(=(0 mins) "starting now" "in {(scow %ud mins)} min"))
    =/  als=(list alarm:cal)  alarms.u.en
    =/  n=@ud  0
    |-  ^-  (list [name=@t body=@t tag=@t])
    ?~  als  ~
    =/  rest  $(als t.als, n +(n))
    ::  when it fires: before the start, or %off from the start or the end
    =/  fire=(unit @da)
      ?-  -.trigger.i.als
        %abs  ~
        %rel  ?.((gte at before.trigger.i.als) ~ `(sub at before.trigger.i.als))
          %off
        =/  base=@da  ?:(end.trigger.i.als end at)
        ?:  late.trigger.i.als  `(add base d.trigger.i.als)
        ?.((gte base d.trigger.i.als) ~ `(sub base d.trigger.i.als))
      ==
    ?~  fire  rest
    ?.  (in-win u.fire)  rest
    ::  one set after the start or near the end says so, not "starting
    ::  now": a task says due or overdue, a day's event or a date-only
    ::  task (a "morning of" alarm) says today
    =/  task=?  ?=(%todo -.event.u.en)
    ::  (all-day:cal counts every task: a task is dated by its due alone)
    =/  dated=?
      ?:  task  =(0 (mod (fall ?:(?=(%todo -.event.u.en) due.event.u.en ~) l.span.r) ~d1))
      (all-day:cal event.u.en)
    =/  said=@t
      ?:  (gth at u.fire)  body
      ?:  &(dated task)
        ?:  (lth u.fire (add at ~d1))  'due today'
        (crip "overdue {(scow %ud (div (sub u.fire at) ~d1))} days")
      ?:  task
        ?:  =(at u.fire)  'due now'
        (crip "overdue {(scow %ud (div (sub u.fire at) ~m1))} min")
      ?:  &(dated (lth u.fire end))  'today'
      ?:  (lte end u.fire)
        ?:  =(end u.fire)  'ending now'
        (crip "ended {(scow %ud (div (sub u.fire end) ~m1))} min ago")
      ?:  =(at u.fire)  'starting now'
      ?:  &(?=(%off -.trigger.i.als) end.trigger.i.als)
        (crip "ends in {(scow %ud (div (sub end u.fire) ~m1))} min")
      (crip "started {(scow %ud (div (sub u.fire at) ~m1))} min ago")
    :_  rest
    :+  name
      ::  a Google reminder pulled before v39 holds its method as text
      ?:(?=(?(%'' %'popup' %'email') desc.i.als) said desc.i.als)
    (crip "cal-{(trip eid.r)}-{(scow %ud idx.r)}-{(scow %ud n)}")
  =/  abs=(list [name=@t body=@t tag=@t])
    %-  zing
    %+  turn  ~(tap by entries)
    |=  [u=eid:cal en=entry:cal]
    ^-  (list [name=@t body=@t tag=@t])
    =/  name=@t  (meta-str:cal (meta-of:cal event.en) 'name')
    =/  als=(list alarm:cal)  alarms.en
    =/  n=@ud  0
    |-  ^-  (list [name=@t body=@t tag=@t])
    ?~  als  ~
    =/  rest  $(als t.als, n +(n))
    ?.  ?=(%abs -.trigger.i.als)  rest
    ?.  (in-win at.trigger.i.als)  rest
    :_  rest
    :+  name
      ?:(=('' desc.i.als) 'reminder' desc.i.als)
    (crip "cal-{(trip u)}-a-{(scow %ud n)}")
  (weld rel abs)
::  +do-sync: fetch each feed, parse its ICS, and convert single
::  (non-recurring) vevents inside [lo hi] into events tagged with
::  feed name + uid. Stable ids: same feed+uid = same event id. ok names
::  the feeds that answered and read; seen is every event id they hold,
::  in the window or not, so +apply-feeds deletes only what a feed that
::  answered no longer has.
+$  feed-sync
  $:  got=(map eid:cal event:cal)
      seen=(set eid:cal)
      ok=(set @t)
      skipped=@ud
  ==
++  feed-id
  |=  [nm=@t uid=@t]
  ^-  @ta
  (crip "gc-{(trip (scot %uw (mug [nm uid])))}")
::  +apply-feeds: a sync's events into the calendar. A feed event goes
::  only when its feed answered and no longer holds it.
++  apply-feeds
  |=  res=feed-sync
  |=  c=calendar:cal
  ^-  calendar:cal
  =/  stale=(list @ta)
    %+  murn  ~(tap by (events-all:cal c))
    |=  [id=@ta e=event:cal]
    =/  f=@t  (meta-str:cal (meta-of:cal e) 'feed')
    ?:  |(=('' f) !(~(has in ok.res) f) (~(has in seen.res) id))  ~
    `id
  =.  c  (roll stale |=([id=@ta acc=_c] (del-ev acc '' id)))
  (roll ~(tap by got.res) |=([[id=@ta e=event:cal] acc=_c] (put-ev acc '' id e)))
::  +ics-event: one parsed single vevent inside [lo hi] as a ship event,
::  read the way an import reads it, tagged with its feed and uid
++  ics-event
  |=  [ve=vevent:ics feed=@t lo=@da hi=@da dz=(unit @t)]
  ^-  (unit event:cal)
  ?~  start.ve  ~
  =/  sd=@da  (naive:ics u.start.ve)
  ?:  |((lth sd lo) (gth sd hi))  ~
  =/  got=(unit (unit [e=entry:cal exdates=(list @da)]))  (mole |.((to-entry:ics ve dz)))
  ?.  ?=([~ ~ *] got)  ~
  =/  ev=event:cal  event.e.u.u.got
  =/  meta=meta:cal  (~(gas by (meta-of:cal ev)) ~[['feed' s+feed] ['uid' s+uid.ve]])
  :-  ~
  ?-  -.ev
    %timed   ev(meta meta)
    %allday  ev(meta meta)
    %date    ev(meta meta)
    %todo    ev(meta meta)
  ==
::  +init-calendar: bring a stored calendar noun to the current shape at
::  startup: lift from phase 1, ensure the %default local calendar exists,
::  and migrate retired preset kinds and rules.
++  init-calendar
  |=  raw=*
  ^-  calendar:cal
  (migrate-rules (migrate-kinds (lift:cal raw)))
::  +migrate-kinds: every event of a retired preset kind as the rrule it
::  phrases (+as-rrule:ics). Its indices do not move, so skips and caps
::  stay put; each changed entry is logged, so it goes out once to
::  wherever its calendar syncs.
++  migrate-kinds
  |=  c=calendar:cal
  ^-  calendar:cal
  %=    c
      cals
    %-  ~(run by cals.c)
    |=  k=cal:cal
    %+  roll  ~(val by entries.k)
    |=  [e=entry:cal acc=_k]
    =/  ev=event:cal  event.e
    ?:  ?=(?(%date %todo) -.ev)  acc
    ::  args the preset cannot read (a day named "Monday", say) leave the
    ::  event as it is: quiet, as the preset kind left it, never a crash
    ::  at every start
    =/  rc=recur:cal  (fall (mole |.((as-rrule:ics recur.ev))) recur.ev)
    ?:  =(rc recur.ev)  acc
    %+  put-entry:cal  acc
    ?-  -.ev
      %timed   e(event ev(recur rc))
      %allday  e(event ev(recur rc))
    ==
  ==
::  +migrate-rules: a DAILY rule with BYDAY and BYMONTHDAY (Friday the
::  13th) was read before v37 as WEEKLY on those days, BYMONTHDAY left
::  out, so the bound stored from its COUNT counted Fridays (COUNT=4 held
::  four). Read as MONTHLY now, that bound would hold four months, and a
::  push would cut the series there. The bound becomes the one that
::  holds the text's COUNT again, once: only while it is still the old
::  reading's (a bound made since is left), and the skips, which named
::  Fridays, go.
++  migrate-rules
  |=  c=calendar:cal
  ^-  calendar:cal
  %=    c
      cals
    %-  ~(run by cals.c)
    |=  k=cal:cal
    %+  roll  ~(val by entries.k)
    |=  [e=entry:cal acc=_k]
    =/  ev=event:cal  event.e
    ?.  ?=(?(%timed %allday) -.ev)  acc
    ?.  =(%rrule name.kind.recur.ev)  acc
    =/  txt=@t
      =/  j=(unit json)  (~(get by args.recur.ev) 'rrule')
      ?.(?=([~ %s *] j) '' p.u.j)
    =/  up=tape  (cuss (trip txt))
    ?.  &(?=(^ (find "FREQ=DAILY" up)) ?=(^ (find "BYDAY=" up)) ?=(^ (find "BYMONTHDAY=" up)))  acc
    =/  r=(unit rule:rr)  (parse:rr txt)
    ?~  r  acc
    ?.  =(%monthly freq.u.r)  acc
    ?~  count.u.r  acc
    =/  n=@ud  u.count.u.r
    =/  dom=(unit @ud)  ?-(-.ev %timed dom.bound.ev, %allday dom.bound.ev)
    ?.  =(dom `n)  acc
    =/  d=@ud  (fall (mole |.((dom-of:ics recur.ev n))) n)
    ?:  =(d n)  acc
    %+  put-entry:cal  acc
    ?-  -.ev
      %timed   e(event ev(dom.bound `d, except.bound ~))
      %allday  e(event ev(dom.bound `d, except.bound ~))
    ==
  ==
::  +kind-table: the rule kinds by name. An event names its kind by rail
::  ([/lib/rules %weekly]); the name is the lookup key, the path is
::  history.
::
++  kind-table
  ^-  (map @ta kind:rules)
  %-  ~(gas by *(map @ta kind:rules))
  :~  [%every k-every]
      [%once k-once]
      [%rrule k-rrule]
  ==
::  +parse-recur: json -> a shared clock [kind args start]. args
::  pass through as the 'args' object verbatim — only the kind file
::  knows what they mean.
::
++  parse-recur
  |=  jon=json
  ^-  (unit recur:cal)
  =/  kind=@t  (gs jon 'kind')
  ?:  =('' kind)  ~
  =/  start=(unit @da)  (gm jon 'start_ms')
  ?~  start  ~
  =/  args=(map @t json)
    =/  a=(unit json)  (~(get jo:json-utils jon) /args)
    ?.(?=([~ %o *] a) ~ p.u.a)
  =/  kn=(unit @tas)  (slaw %tas kind)
  ?~  kn  ~
  ::  a preset kind (daily, weekly, ...) from an older client is the rrule
  ::  it phrases; args it cannot read make the poke a bad one, not a crash
  (mole |.((as-rrule:ics [[/lib/rules u.kn] args u.start])))
::  +parse-event: json -> one of the three event shapes. dz is the
::  calendar's default zone for timed events with none named.
::
++  parse-event
  |=  [jon=json dz=(unit @t)]
  ^-  (unit event:cal)
  =/  cat=@t  (gs jon 'cat')
  ::  meta passes through verbatim; only 'name' is required
  =/  =meta:cal
    =/  mj=(unit json)  (~(get jo:json-utils jon) /meta)
    ?.(?=([~ %o *] mj) ~ p.u.mj)
  ?:  =('' (meta-str:cal meta 'name'))  ~
  ::  date: a bare recurring date, no clock
  ?:  =('date' cat)
    =/  mo=(unit @ud)  (gn jon 'month')
    =/  dy=(unit @ud)  (gn jon 'day')
    ?:  |(?=(~ mo) ?=(~ dy))  ~
    `[%date u.mo u.dy meta]
  ::  todo: a task, due (optional) and done (optional) as moments
  ?:  =('todo' cat)
    `[%todo (gm jon 'due_ms') (bind (gn jon 'done_ms') ms-to-da) meta]
  ::  timed / allday both wrap a recur
  =/  rec=(unit recur:cal)  (parse-recur jon)
  ?~  rec  ~
  ::  rrule args that cannot even be read (an "rrule" that is not text)
  ::  make the poke a bad one: stored, every later read would trip on them
  =/  rule=(unit (unit rule:rr))
    ?.  =(%rrule name.kind.u.rec)  `~
    (mole |.((of-args:rr args.u.rec)))
  ?~  rule  ~
  ::  count (or an RRULE's COUNT) is how many occurrences; the bound is
  ::  the index that holds that many (+dom-of)
  =/  dom=(unit @ud)
    =/  n=(unit @ud)
      =/  c=(unit @ud)  (gn jon 'count')
      ?^  c  ?:(=(0 u.c) ~ c)
      (biff u.rule |=(r=rule:rr count.r))
    ?~(n ~ `(fall (mole |.((dom-of:ics u.rec u.n))) u.n))
  =/  =bound:cal  [dom ~]
  ?:  =('allday' cat)
    =/  days=@ud  (max 1 (fall (gn jon 'span_days') 1))
    `[%allday u.rec days bound meta]
  ::  timed
  =/  zone=(unit @t)
    =/  z=@t  (gs jon 'zone')
    ?:  =('none' z)  ~
    ?:  =('' z)  dz
    ?:((known-zone:rules z) `z dz)
  =/  =fin:cal
    =/  f=@t  (gs jon 'fin')
    ?:  =('to' f)
      =/  ed=@da  (fall (gm jon 'end_ms') *@da)
      ::  a repeating event's end is a length, as ICS reads one: an end
      ::  moment would stretch every occurrence to it
      ?:  =(%once name.kind.u.rec)  [%to ed]
      [%dur ?:((gth ed start.u.rec) (sub ed start.u.rec) ~s0)]
    [%dur (mul (fall (gn jon 'dur_min') 0) ~m1)]
  `[%timed u.rec zone fin bound meta]
::  +parse-alarms: a poke's "alarms". Absent keeps the entry's (%keep),
::  a list replaces them (%set; [] clears), and one that cannot be read
::  refuses the whole poke (%bad, with the reason), never a silent drop
+$  alarms-arg  $%([%keep ~] [%set l=(list alarm:cal)] [%bad why=tape])
++  parse-alarms
  |=  jon=json
  ^-  alarms-arg
  =/  j=(unit json)  ?.(?=([%o *] jon) ~ (~(get by p.jon) 'alarms'))
  ?~  j  [%keep ~]
  ?.  ?=([%a *] u.j)  [%bad "alarms is not a list"]
  =|  out=(list alarm:cal)
  =/  l=(list json)  p.u.j
  |-
  ?~  l  [%set (flop out)]
  =/  a=(each alarm:cal tape)  (parse-alarm i.l)
  ?:  ?=(%| -.a)  [%bad p.a]
  $(l t.l, out [p.a out])
::  +parse-alarm: one alarm by its kind: before (s before the start), at
::  (at_ms), offset (from start or end, after or not, s). s is whole
::  seconds; a negative or fractional one does not read
++  parse-alarm
  |=  j=json
  ^-  (each alarm:cal tape)
  ?.  ?=([%o *] j)  [%| "an alarm is not an object"]
  =/  kind=@t  (gs j 'kind')
  =/  desc=@t  (gs j 'desc')
  =/  s=(unit @ud)  (gn j 's')
  ?:  =('before' kind)
    ?~  s  [%| "before: s missing or not a whole number"]
    [%& [%rel (mul u.s ~s1)] desc]
  ?:  =('at' kind)
    =/  at=(unit @ud)  (gn j 'at_ms')
    ?~  at  [%| "at: at_ms missing or not a whole number"]
    [%& [%abs (ms-to-da u.at)] desc]
  ?:  =('offset' kind)
    ?~  s  [%| "offset: s missing or not a whole number"]
    =/  from=@t  (gs j 'from')
    ?.  |(=('start' from) =('end' from))  [%| "offset: from is start or end"]
    =/  after=(unit json)  (~(get by p.j) 'after')
    ?.  ?=([~ %b *] after)  [%| "offset: after missing or not a boolean"]
    ::  before the start, from the start, is a plain before
    ?:  &(=('start' from) !p.u.after)  [%& [%rel (mul u.s ~s1)] desc]
    [%& [%off =('end' from) p.u.after (mul u.s ~s1)] desc]
  [%| "unknown alarm kind {(trip kind)}"]
::  +set-alarms: an entry's alarms replaced. The etag follows, and the
::  seq (so CalDAV clients and Google hear of it) only when they changed
++  set-alarms
  |=  [c=calendar:cal home=@ta id=@ta l=(list alarm:cal)]
  ^-  calendar:cal
  =/  got=(unit [cid=@ta e=entry:cal])  (locate c home id)
  ?~  got  c
  =/  k=cal:cal  (~(got by cals.c) cid.u.got)
  c(cals (~(put by cals.c) cid.u.got (put-entry:cal k e.u.got(alarms l))))
::  +parse-priority: a poke's "priority" on a task: absent keeps (%keep),
::  0 clears, 1 to 9 sets, and anything else refuses the poke (%bad)
+$  priority-arg  $%([%keep ~] [%set n=@ud] [%bad why=tape])
++  parse-priority
  |=  jon=json
  ^-  priority-arg
  =/  j=(unit json)  ?.(?=([%o *] jon) ~ (~(get by p.jon) 'priority'))
  ?~  j  [%keep ~]
  =/  n=(unit @ud)  (gn jon 'priority')
  ?~  n  [%bad "priority is not a whole number"]
  ?:  (gth u.n 9)  [%bad "priority is 0 to 9"]
  [%set u.n]
::  +set-pri: a task with its priority set (0 is none); any other event
::  as it was
++  set-pri
  |=  [e=event:cal n=@ud]
  ^-  event:cal
  ?.  ?=(%todo -.e)  e
  e(meta ?:(=(0 n) (~(del by meta.e) 'priority') (~(put by meta.e) 'priority' (numb:enjs:format n))))
::
::  outcomes (docs/logging.md): the app's record of what a poke was
::  refused for, a ring of the last few, and of the faults that stand, a
::  map by condition. Both bounded: a record is state, and each write an
::  event.
++  refusals-max  20
++  faults-max  50
::  +refusal-put: outcomes with one more refusal, the oldest dropped
++  refusal-put
  |=  [out=json now=@da action=@t id=@t from=@t why=@t]
  ^-  json
  =/  o=(map @t json)  ?:(?=([%o *] out) p.out ~)
  =/  old=(list json)  =/(r (~(get by o) 'refusals') ?:(?=([~ %a *] r) p.u.r ~))
  =/  row=json
    %-  pairs:enjs:format
    :~  ['at_ms' (numb:enjs:format (da-to-ms now))]
        ['action' s+action]
        ['id' s+id]
        ['from' s+from]
        ['why' s+why]
    ==
  =/  all=(list json)  (snoc old row)
  [%o (~(put by o) 'refusals' [%a (slag (sub (max refusals-max (lent all)) refusals-max) all)])]
::  +faults-of: the faults map of an outcomes record
++  faults-of
  |=  out=json
  ^-  (map @t json)
  =/  f=(unit json)  ?.(?=([%o *] out) ~ (~(get by p.out) 'faults'))
  ?:(?=([~ %o *] f) p.u.f ~)
::  +fault-said: whether the console has heard of a fault row
++  fault-said
  |=  row=json
  ^-  ?
  ?.  ?=([%o *] row)  |
  ?=([~ %b %.y] (~(get by p.row) 'said'))
::  +fault-put: outcomes with a fault standing under key. tell is & when
::  the console should hear of it now: a person can act (say) and it has
::  not been said. A standing fault keeps its since_ms and counts up; a
::  full map drops its stalest entry for a new one.
++  fault-put
  |=  [out=json now=@da key=@t level=@t say=? what=@t remedy=@t]
  ^-  [tell=? out=json]
  =/  o=(map @t json)  ?:(?=([%o *] out) p.out ~)
  =/  fs=(map @t json)  (faults-of out)
  =/  was=(unit json)  (~(get by fs) key)
  =/  now-ms=json  (numb:enjs:format (da-to-ms now))
  =/  said=?  ?~(was | (fault-said u.was))
  =/  row=json
    %-  pairs:enjs:format
    :~  ['since_ms' ?~(was now-ms (numb:enjs:format (fall (gn u.was 'since_ms') 0)))]
        ['last_ms' now-ms]
        ['count' (numb:enjs:format +(?~(was 0 (fall (gn u.was 'count') 0))))]
        ['level' s+level]
        ['said' b+|(said say)]
        ['what' s+what]
        ['remedy' s+remedy]
    ==
  =?  fs  &(?=(~ was) (gte ~(wyt by fs) faults-max))
    =/  l=(list [k=@t v=json])
      %+  sort  ~(tap by fs)
      |=  [a=[k=@t v=json] b=[k=@t v=json]]
      (lth (fall (gn v.a 'last_ms') 0) (fall (gn v.b 'last_ms') 0))
    ?~(l fs (~(del by fs) k.i.l))
  [&(say !said) [%o (~(put by o) 'faults' [%o (~(put by fs) key row)])]]
::  +fault-clear: outcomes without the fault under key. had is & when it
::  was standing, said when the console had heard of it
++  fault-clear
  |=  [out=json key=@t]
  ^-  [said=? had=? out=json]
  =/  o=(map @t json)  ?:(?=([%o *] out) p.out ~)
  =/  fs=(map @t json)  (faults-of out)
  =/  was=(unit json)  (~(get by fs) key)
  ?~  was  [| | out]
  [(fault-said u.was) & [%o (~(put by o) 'faults' [%o (~(del by fs) key)])]]
::  +spans-index: what the cache holds for each event, so a change to
::  one event moves only its refs: the refs per eid with the etag they
::  were built from, and the reach and zone of the build. Kept beside
::  the cache; a build for another reach or zone starts over.
+$  spans-index
  [thru=@da zone=(unit @t) rows=(map eid:cal [=etag:cal refs=(list ref:cal)])]
::  +inflate-all: every event's occurrences through thru, as the cache.
::  The walk goes a day further: its wall is a naive moment, and a zone
::  ahead of UTC places one past thru before it.
++  inflate-all
  |=  [c=calendar:cal kind-for=$-(rail:tarball (unit kind:rules)) thru=@da]
  ^-  cache:cal
  =/  [stops=(map eid:cal @da) o=order:cal]
    (inflate:cal (keyed-events c) kind-for (add thru ~d1) zone.c)
  [thru stops o]
::  +refs-in: every ref an order holds, once each (a span is entered at
::  both its edges)
++  refs-in
  |=  o=order:cal
  ^-  (set ref:cal)
  %+  roll  (tap:on-order:cal o)
  |=  [[@da rs=(set ref:cal)] acc=(set ref:cal)]
  (~(uni in acc) rs)
::  +index-of: the spans index of a cache just built from these entries
++  index-of
  |=  [ca=cache:cal zone=(unit @t) ens=(map eid:cal entry:cal)]
  ^-  spans-index
  =/  by-eid=(map eid:cal (list ref:cal))
    %+  roll  ~(tap in (refs-in order.ca))
    |=  [r=ref:cal acc=(map eid:cal (list ref:cal))]
    (~(put by acc) eid.r [r (fall (~(get by acc) eid.r) ~)])
  :+  thru.ca  zone
  %-  ~(urn by ens)
  |=  [k=eid:cal e=entry:cal]
  [etag.e (fall (~(get by by-eid) k) ~)]
::  +refresh-cache: the cache brought up to the calendar. Every event
::  again when the reach or the zone is not the index's, or the index is
::  not the cache's; else only the events whose etag moved or that went:
::  their refs out of the order, the new ones in. The same cache a full
::  build gives, at the cost of the events that changed.
++  refresh-cache
  |=  $:  ca=cache:cal  ix=spans-index  c=calendar:cal
          kind-for=$-(rail:tarball (unit kind:rules))  thru=@da
      ==
  ^-  [cache:cal spans-index]
  =/  ens=(map eid:cal entry:cal)  (keyed c)
  ?.  &(=(thru thru.ix) =(zone.c zone.ix) =(thru thru.ca))
    =/  new=cache:cal  (inflate-all c kind-for thru)
    [new (index-of new zone.c ens)]
  =/  o=order:cal  order.ca
  =/  stops=(map eid:cal @da)  stops.ca
  =/  rows=(map eid:cal [=etag:cal refs=(list ref:cal)])  rows.ix
  ::  gone, or changed: out
  =/  old=(list [id=eid:cal et=etag:cal refs=(list ref:cal)])  ~(tap by rows.ix)
  |-
  ?^  old
    =/  cur=(unit entry:cal)  (~(get by ens) id.i.old)
    ?:  &(?=(^ cur) =(etag.u.cur et.i.old))  $(old t.old)
    %=  $
      old    t.old
      o      (roll refs.i.old |=([r=ref:cal acc=_o] (del-spans:cal acc r)))
      stops  (~(del by stops) id.i.old)
      rows   (~(del by rows) id.i.old)
    ==
  ::  new, or changed: in
  =/  now=(list [id=eid:cal e=entry:cal])  ~(tap by ens)
  |-
  ?^  now
    =/  had=(unit [=etag:cal refs=(list ref:cal)])  (~(get by rows.ix) id.i.now)
    ?:  &(?=(^ had) =(etag.u.had etag.e.i.now))  $(now t.now)
    =/  one=[stops=(map eid:cal @da) =order:cal]
      %-  inflate:cal
      :^    (~(put by *(map eid:cal event:cal)) id.i.now event.e.i.now)
          kind-for
        (add thru ~d1)
      zone.c
    =/  refs=(list ref:cal)  ~(tap in (refs-in order.one))
    =/  stop=(unit @da)  (~(get by stops.one) id.i.now)
    %=  $
      now    t.now
      o      (roll refs |=([r=ref:cal acc=_o] (add-spans:cal acc eid.r idx.r ~[span.r])))
      stops  ?~(stop (~(del by stops) id.i.now) (~(put by stops) id.i.now u.stop))
      rows   (~(put by rows) id.i.now [etag.e.i.now refs])
    ==
  [[thru stops o] [thru zone.c rows]]
::  +synced-cal-id: deterministic @ta knot id for a linked Google,
::  followed CalDAV, or accepted shared calendar. Uses %uv (lowercase
::  base32) so /shares/<id>.json and /shares/<id>/ always pass stap in
::  the shell's usergroup derivation (+peers-parse-road).
++  synced-cal-id
  |=  [pre=@t key=*]
  ^-  @ta
  (crip "{(trip pre)}-{(trip (scot %uv (mug key)))}")
::  +legacy-cal-id: pre-v48 %uw id, kept only to refuse linking or
::  following the same remote twice on an upgraded ship.
++  legacy-cal-id
  |=  [pre=@t key=*]
  ^-  @ta
  (crip "{(trip pre)}-{(trip (scot %uw (mug key)))}")
::  +cal-id-taken: whether a calendar with this remote's new (%uv) or
::  legacy (%uw) id already exists in the store.
++  cal-id-taken
  |=  [c=calendar:cal pre=@t key=*]
  ^-  ?
  |((~(has by cals.c) (synced-cal-id pre key)) (~(has by cals.c) (legacy-cal-id pre key)))
::  +next-midnight: the next midnight in zone (UTC when ~), as a UTC
::  instant. At a midnight exactly, it is the one after.
++  next-midnight
  |=  [zone=(unit @t) now=@da]
  ^-  @da
  =/  day=@da  (add (day-floor:rules (wall:rules zone now)) ~d1)
  (fall (place:rules zone day) day)
::  +next-days: one calendar's next 8 days, as the family screen reads
::  them. The window runs from midnight today to midnight 8 days on, in
::  the store's zone (UTC when it has none). A timed span is a real
::  instant. An all-day span is the calendar's own dates, at UTC
::  midnight, its end exclusive. Tasks are left out. Events sort by
::  start, then uid.
++  next-days
  |=  [c=calendar:cal ca=cache:cal id=@ta now=@da]
  ^-  json
  ::  the local days, naive, and the instants they start and end at
  =/  lo=@da  (day-floor:rules (wall:rules zone.c now))
  =/  hi=@da  (add lo (mul 8 ~d1))
  =/  from=@da  (fall (place:rules zone.c lo) lo)
  =/  to=@da  (fall (place:rules zone.c hi) hi)
  =/  ens=(map uid:cal entry:cal)  entries:(fall (~(get by cals.c) id) fresh-cal:cal)
  ::  a span is in [a b) when it starts in it, or is still on at a
  =/  over
    |=  [s=span:cal a=@da b=@da]
    &((lth l.s b) |((gte l.s a) (gth r.s a)))
  ::  a day wider each way: all-day spans are naive dates, and no zone
  ::  is a day from UTC
  =/  hits=(list [s=span:cal u=uid:cal ev=event:cal])
    %+  murn  ~(tap in (window:cal order.ca (sub from ~d1) (add to ~d1)))
    |=  r=ref:cal
    ^-  (unit [s=span:cal u=uid:cal ev=event:cal])
    =/  [cid=@ta u=uid:cal]  (unkey eid.r)
    ?.  =(id cid)  ~
    =/  e=(unit entry:cal)  (~(get by ens) u)
    ?~  e  ~
    =/  ev=event:cal  event.u.e
    ?:  ?=(%todo -.ev)  ~
    ?.  ?:((all-day:cal ev) (over span.r lo hi) (over span.r from to))  ~
    `[span.r u ev]
  =/  ms  |=(d=@da (numb:enjs:format (da-to-ms d)))
  %-  pairs:enjs:format
  :~  ['from' (ms from)]
      ['to' (ms to)]
      ['zone' s+(fall zone.c 'UTC')]
      :-  'events'
      :-  %a
      %+  turn
        %+  sort  hits
        |=  [a=[s=span:cal u=uid:cal *] b=[s=span:cal u=uid:cal *]]
        ?.(=(l.s.a l.s.b) (lth l.s.a l.s.b) (aor u.a u.b))
      |=  [s=span:cal u=uid:cal ev=event:cal]
      ^-  json
      =/  m=meta:cal  (meta-of:cal ev)
      %-  pairs:enjs:format
      :~  ['uid' s+u]
          ['title' s+(meta-str:cal m 'name')]
          ['start' (ms l.s)]
          ['end' (ms r.s)]
          ['allday' b+(all-day:cal ev)]
          ['location' s+(meta-str:cal m 'location')]
          ::  a moved instance, <uid>#<recurrence>, is one of a series
          ['series' b+|(!=('once' (ev-kind ev)) ?=(^ (find "#" (trip u))))]
      ==
  ==
--
