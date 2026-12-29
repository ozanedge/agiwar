# Low-volume Bedrock on Render

The game starts in keyword mode. Only the AWS Lambda function in [bedrock.yaml](bedrock.yaml)
can call the model. It uses **Amazon Nova Micro** through the US inference profile
`us.amazon.nova-micro-v1:0`. The game host only needs permission to invoke that one function.

## Before approving a month

Check [AWS Bedrock pricing](https://aws.amazon.com/bedrock/pricing/) for standard on-demand
US inference in Oregon. Confirm USD prices per million text tokens are at most **$0.10 for input**
and **$0.50 for output**, and confirm Nova Micro still has at most a 128K input context.
These are conservative approval thresholds, not live price quotes. Leave approval off if
you cannot confirm them. Do not attach provisioned throughput, additional paid features
or a different model.

The gateway limits requests to 16 KiB of input text and 1,024 output tokens. Even allowing
150,000 input tokens (more than the entire model context, including formatting), the approved
rates would cost at most $0.015512 per call. Each attempted inference permanently uses a
$0.02 slot. The service permits up to **2,000 slots per UTC month ($40)** and **96 per UTC day**
with five seconds between reservations. Failed model calls also count. The gateway stops
before midnight UTC and when its approved month expires. Re-approving the same month
does not refill it.

One atomic DynamoDB update reserves both counters before inference. Missing permissions,
ledger failures, timeouts and uncertain writes all return control to local rules. Both SDK
clients use a single attempt. Reserved Lambda concurrency is one. The server batches all camp
orders into one request. Background Bedrock calls are off by default.

This ceiling covers game inference under the approved rates. It cannot cap the whole AWS
invoice. Lambda, DynamoDB, taxes, changes in rates and other applications can incur separate
charges. Use a dedicated AWS account with no other AI consumers if total spend matters.
Configure an AWS Budget alert as a second check. A budget alert may arrive after spending
occurs. Keep paid mode off if an unconditional invoice guarantee is required.

## One-time setup

1. In AWS **CloudFormation**, select **US West (Oregon)**, create a stack and upload
   [bedrock.yaml](bedrock.yaml). Use a single stack for every game deployment. Set
   `ApprovedMonth` to the current UTC month in `YYYY-MM` format only after checking prices.
   Review and acknowledge the IAM resources. The stack uses one reserved Lambda concurrency
   slot and a DynamoDB table with one provisioned read unit and one write unit.
2. Create a dedicated IAM identity for Render. Attach only the managed policy identified by
   the **RenderPolicyArn** stack output. Never give the game host direct Bedrock or DynamoDB
   permissions. Keep the table and its rows intact across deployments. It has deletion
   protection and is retained if the stack is removed.
3. In the Render service's **Environment** settings, store the dedicated credentials as
   `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, plus `AWS_SESSION_TOKEN` if applicable.
   Set `BEDROCK_ENABLED=on`, keep `FIELD_GENERAL=off` and `ADVISOR=local`, then redeploy.
   Never use a browser variable, Git or chat for credentials. Remove any old OpenAI key.
4. Relay a short order and check the notices. **retrained via bedrock** means that camp
   received a valid model decision. **retrained via stub** means the local rules handled it.
   To monitor reservations, read the `calls` field on the current `billingMonth` row of
   `agiwar-bedrock-budget`. The day counters are `day01` through `day31`.

Each month, review rates and update the existing stack's `ApprovedMonth` parameter.
To stop new paid calls, set it to `off`. To stop the game contacting Lambda too, set
`BEDROCK_ENABLED=off` in Render and redeploy. The game needs no AWS services in that mode.
