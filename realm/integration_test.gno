package proofcircuit

import (
    "chain"
    "chain/banker"
    "strings"
    "testing"
    "time"

)

const poster = address("g1r95r4puygzu4ktlxml797y85mmf367ysflkwxm")
const worker = address("g1dpw937a3552us73u9e4mw6ltuw87ejat8hzmx0")
const testAdmin = address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5")

func TestEscrowTransitions(cur realm, t *testing.T) {
    // Fund the realm as the real transaction handler does before calling Seal.
    realmAddr := chain.PackageAddress("gno.land/r/demo/proofcircuit")
    coins := chain.Coins{{Denom:"ugnot", Amount:3000000}}
    testing.IssueCoins(realmAddr, coins)
    testing.SetOriginCaller(poster)
    testing.SetOriginSend(chain.Coins{{Denom:"ugnot", Amount:1000000}})
    now := time.Now().Unix()
    hash := strings.Repeat("a",64)
    one := strings.Repeat("1",32)
    two := strings.Repeat("2",32)
    three := strings.Repeat("3",32)
    Seal(cross(cur),one,hash,now+60,1000000)
    Seal(cross(cur),two,hash,now+60,1000000)
    Seal(cross(cur),three,hash,now+60,1000000)
    if !strings.Contains(Render("stats"),`"locked":3000000`) { t.Fatal("initial escrow invariant") }

    testing.SetOriginSend(nil)
    testing.SetOriginCaller(worker)
    SubmitWork(cross(cur),one,hash)
    SubmitWork(cross(cur),two,hash)
    if !strings.Contains(Render("stats"),`"submitted":2`) { t.Fatal("two submitted tasks required") }

    testing.SetOriginCaller(testAdmin)
    RecordVerdict(cross(cur),one,hash,hash,true,90)
    if !strings.Contains(Render("task/"+one),`"status":"SETTLED"`) { t.Fatal("approval did not settle") }
    b := banker.NewReadonlyBanker()
    if b.GetCoins(worker).AmountOf("ugnot") != 980000 { t.Fatal("incorrect worker payout") }
    if b.GetCoins(testAdmin).AmountOf("ugnot") != 20000 { t.Fatal("incorrect fee") }
    if b.GetCoins(realmAddr).AmountOf("ugnot") != 2000000 { t.Fatal("escrow balance after approval") }

    SetReviewer(cross(cur),testAdmin,true)
    RecordHold(cross(cur),two,hash,hash)
    if !strings.Contains(Render("task/"+two),`"status":"HELD"`) { t.Fatal("referral did not hold") }
    RecordVerdict(cross(cur),two,hash,hash,false,100)
    if b.GetCoins(poster).AmountOf("ugnot") != 1000000 { t.Fatal("incorrect refund") }

    context := testing.GetContext()
    context.Time = time.Unix(now+61,0)
    context.CurrentRealm = testing.NewUserRealm(poster)
    context.OriginCaller = poster
    testing.SetContext(context)
    testing.SetRealm(testing.NewUserRealm(poster))
    Reclaim(cross(cur),three)
    if b.GetCoins(poster).AmountOf("ugnot") != 2000000 || b.GetCoins(realmAddr).AmountOf("ugnot") != 0 {
        t.Fatal("expiry refund must return the remaining escrow")
    }
    if !strings.Contains(Render("stats"),`"locked":0`) { t.Fatal("no locked balance after settlement and refunds") }
}
