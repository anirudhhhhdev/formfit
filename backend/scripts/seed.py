"""Create or reset the demo account (demo@formfit.app / demo1234) with ~7 weeks of simulated history
ending today.

    python -m scripts.seed

The logic lives in app/services/demo.py and also runs automatically: when the demo user signs in
and the data is older than 12 hours, the API re-seeds it in the background. So nobody has to run
this against the production database by hand; it is here for local setup.
"""
import asyncio

from app.db import close_client, ensure_indexes, get_db
from app.services.demo import EMAIL, PASSWORD, seed_demo


async def main():
    await ensure_indexes()
    res = await seed_demo(get_db())
    print(f"seeded {res['sessions']} sessions / {res['reps']} reps for {EMAIL} (password {PASSWORD})")
    await close_client()


if __name__ == "__main__":
    asyncio.run(main())
