# Software deployment record

The approved Onyx realm remains `gno.land/r/g1nq9yancgvdp3xqwwzchnl39hd9qluq87dj4qda/proofcircuit`. Production keeps this exact path for standard escrow and its historical proofs.

## Local candidate

- Realm `gno.land/r/g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5/proofcircuit/v23` deployed on the loopback validator at block **1154**.
- Deployment transaction `bcc74adcdfaec908a0019457c56f67a69edd40678fa0ed065f62bd19feb11177`, with **69,275,038 gas**, **86,267 bytes** of state deposit and **8,826,700 test micro-GNOT** total charged.
- Native evidence checks independently matched the typed deployment transaction to the active package, read the sealed 200 basis point fee, and hashed the deployed source file as `5ac75f55a3794435db558ac5fabcfd6e044f0a2c3e6d55657c5b08c2d90f7230`.
- A separate native consumer uploaded at block **1112** and directly read statistics from the local v22 package via a Gno import. The package uses the same native query interface as v23.

The candidate version marker is exposed through the workflow API. Frontend writes remain gated to a compatible configured realm. Release validation never requires modifying the approved original package.
