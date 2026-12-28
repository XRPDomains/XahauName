import type {XahauNameClient, TxResult} from '@xahauname/sdk';

/** Resume a winning claim from validated state, including a previously submitted finalize. */
export async function claimFinalizedAuction(client:XahauNameClient,domain:string,roundId:string,
    progress:(message:string)=>void,receipt:(label:string,result:TxResult)=>void){
    const winner=client.signerAddress;
    const inspect=async()=>{
        const {round}=await client.auction.inspect(domain);
        if(!round||round.id!==roundId)throw new Error('This round changed. Check the name again.');
        if(!winner||round.leader!==winner||client.signerAddress!==winner)throw new Error('Connect the winning wallet to claim this name.');
        return round;
    };
    let round=await inspect();
    if(round.phase===0||round.phase===1){
        if(round.phase===0 && await client.auction.ledgerTime(await client.getLedgerHash())<BigInt(round.endsAt))
            throw new Error('Bidding is still live on this name.');
        progress('Finalize your winning bid');
        receipt('Finalize round',await client.auction.finalize(domain,roundId));
        round=await inspect();
    }
    if(round.phase!==2 && round.phase!==4)throw new Error('Check the round again before continuing.');
    const current=await client.registrar.getRegistrationStatus(domain);
    if(current.stage==='claimed' && current.owner===winner && current.tokenOwner===winner)return current;
    if(round.phase===4){
        progress('Waiting for your claim offer…');
        const offer=await client.registrar.waitForOffer(domain);
        if(offer.recipient!==winner)throw new Error('This offer is not for the winning wallet.');
        progress('Accept your name');
        receipt('Accept name',await client.registrar.claimIncoming(domain));
    }
    const status=await client.registrar.waitForClaimed(domain);
    if(status.owner!==winner||status.tokenOwner!==winner)throw new Error('Ownership has not been confirmed yet.');
    return status;
}
