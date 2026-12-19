use anchor_lang::prelude::*;
use ephemeral_rollups_sdk::{
    anchor::{vrf, vrf_callback},
    vrf::{
        consts::{program_identity_pubkey, DEFAULT_QUEUE},
        instructions::{create_request_randomness_ix_const, RequestRandomnessParams},
        types::SerializableAccountMeta,
    },
};

declare_id!("4VjNQeAYmsm8b3GpAuGP9AquhGc9sBCDuamoukvXsS1w");

// One free S0 starter per signer. A new product or odds table needs its own domain.
const PACK: &[u8] = b"s0-starter-v1";
const IDENTITY: Pubkey = program_identity_pubkey(&crate::ID);

#[program]
pub mod pack_vrf {
    use super::*;

    pub fn request_starter(ctx: Context<RequestStarter>) -> Result<()> {
        let receipt = &mut ctx.accounts.receipt;
        receipt.player = ctx.accounts.payer.key();
        let params = RequestRandomnessParams {
            payer: receipt.player,
            oracle_queue: ctx.accounts.oracle_queue.key(),
            callback_program_id: ID,
            callback_discriminator: instruction::FulfillStarter::DISCRIMINATOR.to_vec(),
            caller_seed: receipt.key().to_bytes(),
            accounts_metas: Some(vec![SerializableAccountMeta {
                pubkey: receipt.key(),
                is_signer: false,
                is_writable: true,
            }]),
            ..Default::default()
        };
        let ix = create_request_randomness_ix_const(params, IDENTITY);
        ctx.accounts
            .invoke_signed_vrf(&ctx.accounts.payer.to_account_info(), &ix)?;
        Ok(())
    }

    pub fn fulfill_starter(ctx: Context<FulfillStarter>, randomness: [u8; 32]) -> Result<()> {
        ctx.accounts.receipt.fulfill(randomness)
    }
}

#[vrf]
#[derive(Accounts)]
pub struct RequestStarter<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(init, payer = payer, space = 8 + StarterReceipt::INIT_SPACE,
              seeds = [PACK, payer.key().as_ref()], bump)]
    pub receipt: Account<'info, StarterReceipt>,
    /// CHECK: Only the MagicBlock base-layer queue. No user-supplied test oracle.
    #[account(mut, address = DEFAULT_QUEUE)]
    pub oracle_queue: UncheckedAccount<'info>,
}

// Adds and authenticates the MagicBlock signer scoped to this program.
#[vrf_callback]
#[derive(Accounts)]
pub struct FulfillStarter<'info> {
    #[account(mut)]
    pub receipt: Account<'info, StarterReceipt>,
}

#[account]
#[derive(InitSpace)]
pub struct StarterReceipt {
    pub player: Pubkey,
    pub fulfilled: bool,
    pub randomness: [u8; 32],
}

impl StarterReceipt {
    fn fulfill(&mut self, randomness: [u8; 32]) -> Result<()> {
        require!(!self.fulfilled, PackError::AlreadyFulfilled);
        self.randomness = randomness;
        self.fulfilled = true;
        Ok(())
    }
}

#[error_code]
pub enum PackError {
    #[msg("This starter pack has already been drawn")]
    AlreadyFulfilled,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zero_is_a_valid_result_and_cannot_be_replaced() {
        let mut receipt = StarterReceipt {
            player: Pubkey::new_unique(),
            fulfilled: false,
            randomness: [0; 32],
        };
        assert_eq!(StarterReceipt::INIT_SPACE, 65);
        receipt.fulfill([0; 32]).unwrap();
        assert!(receipt.fulfilled);
        assert!(receipt.fulfill([1; 32]).is_err());
        assert_eq!(receipt.randomness, [0; 32]);
    }
}
