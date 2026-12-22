# Authentication and session recovery flow

## Product flow

1. A visitor enters the authentication area to sign in, register, recover access or complete profile setup.
2. After a successful action, the product returns the person to the requested protected route or an appropriate signed-in home state.
3. Invalid credentials, expired recovery state, incomplete profile and remote-service failure each keep the person in a recoverable authentication screen.

## States and rules

The product authentication APIs are service-backed, so password policy, verification and session revocation semantics cannot be established here. GoSkillUp has explicit email verification, maintenance handling and token-version session invalidation. These remain server controls; UI parity should cover only entry, validation feedback, loading and safe return-path sequencing.

