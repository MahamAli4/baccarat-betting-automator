import time
import json
import logging
import traceback
from datetime import datetime
from typing import Optional, List
import undetected_chromedriver as uc
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler("baccarat_bot.log"),
        logging.StreamHandler()
    ]
)

# SELECTORS (Placeholders - MUST BE UPDATED WITH REAL SITE SELECTORS)
SELECTORS = {
    "login_btn": "//button[contains(text(), 'Login')]",  # XPath
    "username_input": "username",  # Name
    "password_input": "password",  # Name
    "submit_login": "//button[@type='submit']",  # XPath
    "result_history": ".last-result-class",  # CSS - Needs to be found on live site
    "bet_player": "//div[@id='bet-player']",  # XPath - Placeholder
    "bet_banker": "//div[@id='bet-banker']",  # XPath - Placeholder
    "chip_value_prefix": "//div[contains(@class, 'chip-')]" # XPath base
}

class BaccaratBot:
    def __init__(self, config_path: str = 'config.json'):
        self.config_path = config_path
        self.config = self.load_config()
        self.driver = None
        
        # Session State
        self.current_bankroll = self.config.get('startingBankroll', 1000)
        self.hands_played_session = 0
        self.session_start_time = None
        
        # Streak Tracking
        self.streak_side = None
        self.streak_count = 0
        self.last_result = None
        
        # Strategy State
        self.primary_idx = 0
        self.primary_active = False
        self.secondary_idx = 0
        self.secondary_active = False
        
        # Statistics
        self.primary_profit = 0.0
        self.primary_bets = 0
        self.secondary_profit = 0.0
        self.secondary_bets = 0
        self.run_histogram = {}

    def load_config(self):
        with open(self.config_path, 'r') as f:
            return json.load(f)

    def init_driver(self):
        if self.driver:
            try:
                self.driver.quit()
            except:
                pass
        options = uc.ChromeOptions()
        options.add_argument('--start-maximized')
        # options.add_argument('--headless') # Uncomment for headless
        self.driver = uc.Chrome(options=options)

    def login(self, creds):
        logging.info(f"Logging in with user: {creds['userId']}")
        try:
            self.driver.get(self.config['site_url'])
            # Wait for login elements
            WebDriverWait(self.driver, 15).until(
                EC.element_to_be_clickable((By.XPATH, SELECTORS['login_btn']))
            ).click()
            
            self.driver.find_element(By.NAME, SELECTORS['username_input']).send_keys(creds['userId'])
            self.driver.find_element(By.NAME, SELECTORS['password_input']).send_keys(creds['password'])
            self.driver.find_element(By.XPATH, SELECTORS['submit_login']).click()
            
            time.sleep(5) # Wait for redirect
            self.driver.get(self.config['live_casino_url'])
            time.sleep(5) # Wait for lobby
            return True
        except Exception as e:
            logging.error(f"Login failed: {e}")
            return False

    def get_latest_result(self) -> Optional[str]:
        """Scrapes the result. Returns 'PLAYER', 'BANKER', 'TIE' or None."""
        try:
            # THIS NEEDS REAL LOGIC BASED ON THE SITE DOM
            # For now, we simulate strictly for testing flow or use the placeholder
            # On a real live casino, this is often an image or canvas, requiring OCR or network sniffing.
            # Assuming simple text for now:
            element = self.driver.find_element(By.CSS_SELECTOR, SELECTORS['result_history'])
            text = element.text.upper()
            if "PLAYER" in text: return "PLAYER"
            if "BANKER" in text: return "BANKER"
            if "TIE" in text: return "TIE"
        except:
            return None 
        return None

    def place_bet(self, side: str, amount: float) -> bool:
        logging.info(f"ACTION: Placing bet ${amount} on {side}")
        try:
            # Selector logic for chips and betting spot would go here
            # xpath = SELECTORS['bet_player'] if side == "PLAYER" else SELECTORS['bet_banker']
            # element = self.driver.find_element(By.XPATH, xpath)
            # element.click()
            
            # Mock deduction
            self.current_bankroll -= amount
            if side == "PLAYER":
                self.primary_profit -= amount # Adjust based on win/loss later
            else:
                self.primary_profit -= amount # Adjust based on win/loss
            return True
        except Exception as e:
            logging.error(f"Failed to place bet: {e}")
            return False

    def check_reshuffle(self) -> bool:
        # Improve this with actual DOM checking for "Shoe Change" or "Reshuffle" text
        return False

    def process_result(self, result: str):
        if result == "TIE":
            return # Ties don't break streaks usually, but don't add to them in this logic
            
        # Update Streak
        if self.streak_side == result:
            self.streak_count += 1
        else:
            self.streak_side = result
            self.streak_count = 1
            
        # Histogram
        self.run_histogram[self.streak_count] = self.run_histogram.get(self.streak_count, 0) + 1
        logging.info(f"Result: {result} | Current Streak: {self.streak_side} x {self.streak_count}")

    def should_bet(self, strategy_config, current_idx, is_primary: bool) -> tuple[bool, int, Optional[str]]:
        """
        Determines if we should bet based on strategy config and current state.
        Returns: (ShouldBet, NewIndex, SideToBet)
        """
        strat_name = "Primary" if is_primary else "Secondary"
        
        # 1. Check BetOn Filter
        allowed_side = strategy_config.get('betOn', 'Both').upper()
        if allowed_side != "BOTH" and allowed_side != self.streak_side:
            # If we are only betting on Player, and streak is Banker, we shouldn't start/continue?
            # Requirement: "If Player, then betting will only occur on streak of Players."
            return False, 0, None

        # 2. Check Streak Start
        if self.streak_count < strategy_config['streakStart']:
            # Reset index if we lose the streak requirement? 
            # Usually if a streak breaks, we reset. If we are just building up, we wait.
            # If we were active and streak broke (side changed), process_result handles the side change before this.
            # So if streak_count < required, we are definitely not betting.
            return False, 0, None

        # 3. Check Betting Array
        bet_array = strategy_config['bettingArray']
        if current_idx >= len(bet_array):
            # End of array
            return False, 0, None
            
        amount = bet_array[current_idx]
        if amount is None:
            # explicit stop
            return False, 0, None
            
        return True, current_idx, self.streak_side

    def run_session(self):
        logging.info("Starting new session...")
        self.session_start_time = datetime.now()
        self.hands_played_session = 0
        
        # Reset local state
        self.streak_count = 0
        self.streak_side = None
        self.primary_active = False
        self.primary_idx = 0
        self.secondary_active = False
        self.secondary_idx = 0
        
        # Login Rotation
        creds = self.config['credentials'][0] # Simple first one for now, can perform rotation
        if not self.login(creds):
            return

        last_processed = None
        
        try:
            while True:
                # 1. Global Checks
                # Bankroll
                if self.current_bankroll < self.config['minBankrollThreshold']:
                    logging.warning("Bankroll below threshold. Ending session.")
                    break
                
                # Hands Limit
                if self.config.get('totalHandsLimit') and self.hands_played_session >= self.config['totalHandsLimit']:
                    logging.info("Hands limit reached.")
                    break
                    
                # Time Limit
                elapsed_min = (datetime.now() - self.session_start_time).total_seconds() / 60
                if self.config.get('playTimeMinutes') and elapsed_min >= self.config['playTimeMinutes']:
                    logging.info("Play time limit reached.")
                    break

                # 2. Reshuffle Check
                if self.check_reshuffle() or (self.config.get('reshuffleReset') and False): # status check placeholder
                     logging.info("Reshuffle detected. Resetting streaks.")
                     self.streak_count = 0
                     self.streak_side = None
                     self.primary_active = False
                     self.secondary_active = False

                # 3. Get Result
                result = self.get_latest_result()
                
                if result and result != last_processed:
                    self.process_result(result)
                    last_processed = result
                    self.hands_played_session += 1
                    
                    # 4. Betting Logic
                    bet_made = False
                    
                    # --- Primary Strategy ---
                    # Check if we should start or continue
                    # Logic: If we are active, we try to bet next step.
                    # If we are NOT active, we check if we met streak start
                    
                    # If the streak BROKE (side changed), active should reset.
                    # This happens implicitly because process_result updates streak_side.
                    # If streak_side changed, streak_count became 1.
                    # If streak_count < streakStart, should_bet returns False.
                    
                    # However, if we were in a sequence and the streak BROKE, we lost the last bet.
                    # We need to handle that logic? The user didn't specify martingale/progression on loss, 
                    # just "Betting array". We assume we move to next array item if we win? 
                    # Or always move? "Ex. (5, 15...)" implies a fixed sequence.
                    # User: "if None, then betting stops."
                    
                    # Assumption: We progress through array on every bet OF THAT STREAK.
                    # If streak ends, we reset.
                    
                    should_p, idx_p, side_p = self.should_bet(self.config['primary'], self.primary_idx, True)
                    
                    if should_p:
                        amt = self.config['primary']['bettingArray'][idx_p]
                        self.place_bet(side_p, amt)
                        self.primary_bets += 1
                        self.primary_idx += 1
                        self.primary_active = True
                        bet_made = True
                    else:
                        self.primary_active = False
                        self.primary_idx = 0
                        
                    # --- Secondary Strategy ---
                    # Only if Primary is NOT betting
                    if not bet_made:
                        should_s, idx_s, side_s = self.should_bet(self.config['secondary'], self.secondary_idx, False)
                        if should_s:
                            amt = self.config['secondary']['bettingArray'][idx_s]
                            self.place_bet(side_s, amt)
                            self.secondary_bets += 1
                            self.secondary_idx += 1
                            self.secondary_active = True
                            bet_made = True
                        else:
                            self.secondary_active = False
                            self.secondary_idx = 0

                time.sleep(self.config['check_interval'])
                
        finally:
            self.save_logs()
            if self.driver:
                self.driver.quit()

    def save_logs(self):
        with open("session_results.txt", "a") as f:
            f.write(f"\n--- SESSION ENDED {datetime.now()} ---\n")
            f.write(f"END final_bankroll={self.current_bankroll:.2f}\n")
            f.write(f"Primary Streak profit={self.primary_profit:.2f} bets_made={self.primary_bets}\n")
            f.write(f"Secondary Streak profit={self.secondary_profit:.2f} bets_made={self.secondary_bets}\n")
            f.write("Run-length histogram:\n")
            for k, v in sorted(self.run_histogram.items()):
                f.write(f"Length {k}: {v}\n")

    def run_forever(self):
        """Outer loop for Restore Time"""
        while True:
            self.run_session()
            
            restore_min = self.config.get('restoreTimeMinutes', 30)
            logging.info(f"Session ended. Waiting {restore_min} minutes before restart...")
            time.sleep(restore_min * 60)

if __name__ == "__main__":
    bot = BaccaratBot()
    bot.run_forever()
