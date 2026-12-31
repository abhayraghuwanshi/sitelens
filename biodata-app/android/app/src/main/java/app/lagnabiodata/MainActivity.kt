package app.lagnabiodata

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import app.lagnabiodata.ui.LagnaRoot

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent { LagnaRoot(graph) }
    }

    override fun onStart() {
        super.onStart()
        graph.onForeground()
    }
}
